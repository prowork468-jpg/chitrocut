import { ExportOptions, StudioProject } from '../types/studio';
import { renderStudioFrame, SceneImageCache } from './canvasRenderer';
import { getCanvasDimensions, getMappedDuration } from './timelineMath';

export interface ExportProgress {
  percent: number;
  currentSec: number;
  totalSec: number;
  phase: 'preparing' | 'rendering' | 'finalizing';
}

function pickSupportedMimeType(): { mimeType: string; ext: string } {
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

/**
 * Renders the studio timeline + voiceover audio in real time into a downloadable
 * video blob using HTML5 Canvas captureStream + Web Audio MediaStreamDestination.
 */
export async function exportProjectVideo(
  project: StudioProject,
  options: ExportOptions,
  onProgress: (progress: ExportProgress) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; filename: string }> {
  const mappedDur = getMappedDuration(project.scenes);
  const totalSec =
    options.rangeMode === 'mapped'
      ? Math.max(1, mappedDur)
      : Math.max(mappedDur, project.audioDuration, 1);

  onProgress({ percent: 0, currentSec: 0, totalSec, phase: 'preparing' });

  const { width, height } = getCanvasDimensions(project.aspectRatio, options.resolution);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for export.');

  // Preload first batch of scene images so frame 0 renders crisply
  const cache = new SceneImageCache(64);
  const preloadPromises = project.scenes
    .slice(0, 12)
    .map((s) => cache.preload(s.imageUrl));
  await Promise.all(preloadPromises);

  if (signal.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  const videoStream = canvas.captureStream(options.fps);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let audioCtx: AudioContext | null = null;
  const scheduledSources: AudioBufferSourceNode[] = [];
  const decodedParts: Array<{ buffer: AudioBuffer; startOffset: number; duration: number }> = [];

  const partsToExport =
    project.voiceParts.length > 0
      ? project.voiceParts
      : project.audioUrl
      ? [
          {
            id: 'fallback',
            name: project.audioName,
            url: project.audioUrl,
            duration: project.audioDuration,
            startOffset: 0,
            endOffset: project.audioDuration,
            peaks: [],
            pauseMidpoints: [],
            status: 'ready' as const,
          },
        ]
      : [];

  if (partsToExport.length > 0) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();

      for (const part of partsToExport) {
        if (signal.aborted) break;
        if (part.startOffset >= totalSec) continue;
        try {
          const resp = await fetch(part.url);
          const buf = await resp.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(buf);
          decodedParts.push({
            buffer: decoded,
            startOffset: part.startOffset,
            duration: Math.min(decoded.duration, Math.max(0, totalSec - part.startOffset)),
          });
        } catch {
          // Skip undecodable audio chunk rather than aborting full video render
        }
      }

      if (decodedParts.length > 0) {
        for (const item of decodedParts) {
          const src = audioCtx.createBufferSource();
          src.buffer = item.buffer;
          src.connect(dest);
          scheduledSources.push(src);
        }
        combinedTracks.push(...dest.stream.getAudioTracks());
      }
    } catch {
      // Continue video-only if AudioContext is unavailable
    }
  }

  const combinedStream = new MediaStream(combinedTracks);
  const { mimeType, ext } = pickSupportedMimeType();

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: options.resolution === '1080p' ? 8_000_000 : 4_500_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  return new Promise<{ blob: Blob; filename: string }>((resolve, reject) => {
    let rafId = 0;
    let finished = false;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      for (const src of scheduledSources) {
        try {
          src.stop();
        } catch {
          // ignore
        }
      }
      audioCtx?.close().catch(() => {});
      combinedStream.getTracks().forEach((t) => t.stop());
    };

    const handleAbort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      reject(new DOMException('Export cancelled', 'AbortError'));
    };

    signal.addEventListener('abort', handleAbort, { once: true });

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      cleanup();
      const blob = new Blob(chunks, { type: mimeType });
      const safeTitle = (project.title || 'chitracut-video')
        .replace(/[^\w\u0980-\u09FF-]+/g, '_')
        .slice(0, 48);
      resolve({ blob, filename: `${safeTitle}.${ext}` });
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('MediaRecorder encountered an encoding error.'));
    };

    // Ensure AudioContext is actively running before scheduling & starting MediaRecorder
    const startExportLoop = async () => {
      if (audioCtx && audioCtx.state === 'suspended') {
        try {
          await audioCtx.resume();
        } catch {
          // continue with wall-clock fallback if resume fails
        }
      }
      if (finished || signal.aborted) return;

      // Draw frame 0 crisply before starting recorder
      renderStudioFrame(ctx, project, 0, cache);
      recorder.start(250);

      let baseAudioTime: number | null = null;
      if (audioCtx && scheduledSources.length > 0) {
        // Small 60ms scheduling lead so all audio parts lock onto exact sample 0
        baseAudioTime = audioCtx.currentTime + 0.06;
        for (let i = 0; i < scheduledSources.length; i++) {
          const meta = decodedParts[i];
          if (meta.duration > 0) {
            scheduledSources[i].start(baseAudioTime + meta.startOffset, 0, meta.duration);
          }
        }
      }

      const startWall = performance.now();
      let lastPreloadIdx = 0;

      const step = () => {
        if (finished || signal.aborted) return;

        // Lock frame timestamps to the AudioContext hardware clock when audio is active
        // so 15–20 minute / 570-scene videos never suffer A/V drift!
        const elapsedSec =
          audioCtx && baseAudioTime !== null && audioCtx.state === 'running'
            ? Math.max(0, audioCtx.currentTime - baseAudioTime)
            : (performance.now() - startWall) / 1000;
        const currentSec = Math.min(totalSec, elapsedSec);

        // Continuously preload the next 12 images ahead of the playhead (critical for 570+ scenes)
        while (
          lastPreloadIdx < project.scenes.length - 1 &&
          project.scenes[lastPreloadIdx].endTime < currentSec
        ) {
          lastPreloadIdx += 1;
        }
        cache.preloadAround(project.scenes, lastPreloadIdx, 12);

        renderStudioFrame(ctx, project, currentSec, cache);
        onProgress({
          percent: Math.min(99, Math.round((currentSec / totalSec) * 100)),
          currentSec,
          totalSec,
          phase: 'rendering',
        });

        if (elapsedSec >= totalSec) {
          onProgress({ percent: 100, currentSec: totalSec, totalSec, phase: 'finalizing' });
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
          return;
        }

        rafId = requestAnimationFrame(step);
      };

      rafId = requestAnimationFrame(step);
    };

    startExportLoop().catch((err) => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(err instanceof Error ? err : new Error('Failed to start video export.'));
    });
  });
}
