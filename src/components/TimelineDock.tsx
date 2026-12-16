import React, { useEffect, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, Maximize2, Music } from 'lucide-react';
import { SceneItem, VoicePart } from '../types/studio';
import { formatTimecode, getMappedDuration } from '../utils/timelineMath';

interface TimelineDockProps {
  scenes: SceneItem[];
  selectedSceneId: string | null;
  currentTime: number;
  audioDuration: number;
  audioName: string;
  voiceParts: VoicePart[];
  waveformPeaks: number[];
  pauseMidpoints: number[];
  onSelectScene: (scene: SceneItem) => void;
  onSeek: (timeSec: number) => void;
  onOpenVoiceTab: () => void;
}

export function TimelineDock({
  scenes,
  selectedSceneId,
  currentTime,
  audioDuration,
  audioName,
  voiceParts,
  waveformPeaks,
  pauseMidpoints,
  onSelectScene,
  onSeek,
  onOpenVoiceTab,
}: TimelineDockProps) {
  const [pxPerSec, setPxPerSec] = useState(26);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const mappedDuration = getMappedDuration(scenes);
  const totalTimelineSec = Math.max(mappedDuration + 4, audioDuration, 30);
  const trackWidthPx = Math.max(960, Math.round(totalTimelineSec * pxPerSec));

  // Draw audio waveform on high-DPI canvas
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const width = Math.min(16000, trackWidthPx);
    const height = 42;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    const audioPixelWidth =
      audioDuration > 0 ? Math.min(width, audioDuration * pxPerSec) : width;

    // Draw subtle baseline
    ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.fillRect(0, height / 2, audioPixelWidth, 1);

    if (waveformPeaks.length > 0) {
      const barStep = audioPixelWidth / waveformPeaks.length;
      const barW = Math.max(1.2, barStep * 0.65);

      for (let i = 0; i < waveformPeaks.length; i++) {
        const amp = waveformPeaks[i];
        const barH = Math.max(2, amp * (height - 8));
        const x = i * barStep;
        const t = (i / waveformPeaks.length) * audioDuration;
        ctx.fillStyle =
          t <= mappedDuration
            ? 'rgba(245, 158, 11, 0.62)'
            : 'rgba(148, 163, 184, 0.34)';
        ctx.fillRect(x, (height - barH) / 2, barW, barH);
      }
    }

    // Draw subtle vertical ticks for detected speech pauses
    if (pauseMidpoints.length > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      for (const p of pauseMidpoints) {
        const x = p * pxPerSec;
        if (x > audioPixelWidth) break;
        ctx.fillRect(x, 0, 1, 6);
      }
    }
  }, [waveformPeaks, pauseMidpoints, trackWidthPx, audioDuration, mappedDuration, pxPerSec]);

  const timeFromClientX = (clientX: number) => {
    const container = scrollContainerRef.current;
    if (!container) return 0;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left + container.scrollLeft;
    return Math.max(0, Math.min(totalTimelineSec, x / pxPerSec));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    onSeek(timeFromClientX(e.clientX));
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    onSeek(timeFromClientX(e.clientX));
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  // Ruler tick spacing adapts to zoom
  const tickInterval = pxPerSec >= 35 ? 2 : pxPerSec >= 18 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = 0; t <= totalTimelineSec; t += tickInterval) {
    ticks.push(t);
  }

  const handleFitMapped = () => {
    const container = scrollContainerRef.current;
    if (!container || mappedDuration <= 0) return;
    const targetPx = Math.max(10, Math.min(60, (container.clientWidth - 40) / mappedDuration));
    setPxPerSec(Math.round(targetPx));
    container.scrollLeft = 0;
  };

  return (
    <section
      aria-label="Multi-track timeline"
      className="h-48 shrink-0 border-t border-white/[0.08] bg-[#11141B] flex flex-col select-none"
    >
      {/* Timeline Toolbar */}
      <div className="h-9 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-[#94A3B8] min-w-0 truncate">
          <span className="font-medium text-[#E2E8F0]">Timeline</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            {scenes.length} scenes
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            {formatTimecode(mappedDuration)} mapped
          </span>
          <span aria-hidden="true" className="hidden sm:inline">·</span>
          <span className="hidden sm:inline font-mono tabular-nums truncate">
            {voiceParts.length > 1
              ? `${voiceParts.length} voice parts (${formatTimecode(audioDuration)})`
              : `${audioName} (${formatTimecode(audioDuration)})`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenVoiceTab}
            className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded text-xs font-medium text-amber-300 hover:text-amber-200 hover:bg-amber-500/10 transition-colors whitespace-nowrap"
          >
            <Music className="h-3 w-3" aria-hidden="true" />
            <span>Voice Parts ({voiceParts.length})</span>
          </button>
          <button
            type="button"
            onClick={handleFitMapped}
            aria-label="Fit mapped scenes to view"
            className="h-7 px-2.5 inline-flex items-center gap-1 rounded text-xs text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            onClick={() => setPxPerSec((z) => Math.max(6, Math.round(z * 0.75)))}
            aria-label="Zoom out timeline"
            className="h-7 w-7 inline-flex items-center justify-center rounded text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPxPerSec((z) => Math.min(80, Math.round(z * 1.3)))}
            aria-label="Zoom in timeline"
            className="h-7 w-7 inline-flex items-center justify-center rounded text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#0D0F14]"
      >
        <div
          style={{ width: `${trackWidthPx}px` }}
          className="relative h-full flex flex-col"
        >
          {/* Time Ruler (click/drag to scrub) */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="h-6 shrink-0 border-b border-white/[0.07] bg-[#131720] relative cursor-ew-resize"
          >
            {ticks.map((t) => (
              <div
                key={t}
                style={{ left: `${t * pxPerSec}px` }}
                className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
              >
                <span className="text-[10px] font-mono tabular-nums text-[#64748B] pl-1 leading-none pb-1">
                  {formatTimecode(t)}
                </span>
                <div className="w-px h-1.5 bg-white/20" />
              </div>
            ))}
          </div>

          {/* Visual Scene Clips Track */}
          <div className="h-[68px] shrink-0 relative border-b border-white/[0.06] bg-[#0F1218]">
            {scenes.map((scene) => {
              const left = scene.startTime * pxPerSec;
              const width = Math.max(24, (scene.endTime - scene.startTime) * pxPerSec - 2);
              const isSelected = scene.id === selectedSceneId;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => {
                    onSelectScene(scene);
                  }}
                  aria-label={`Timeline scene ${scene.index}: ${scene.text || 'Untitled'}`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                  className={`absolute top-1.5 bottom-1.5 rounded overflow-hidden text-left transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    isSelected
                      ? 'border-amber-400 bg-[#252B3B] z-10'
                      : 'border-white/[0.1] bg-[#181C26] hover:border-white/25'
                  }`}
                >
                  {scene.imageUrl && (
                    <img
                      src={scene.imageUrl}
                      alt=""
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none"
                    />
                  )}
                  <div className="relative h-full px-1.5 py-1 flex flex-col justify-between bg-gradient-to-t from-black/75 via-black/30 to-black/40">
                    <span className="text-[10px] font-mono tabular-nums font-semibold text-amber-300 leading-none">
                      #{String(scene.index).padStart(3, '0')}
                    </span>
                    <span className="text-[11px] text-[#F1F3F7] truncate leading-tight">
                      {scene.text || 'No caption'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Voiceover Audio Waveform Track */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="flex-1 relative bg-[#0B0D12] cursor-ew-resize flex items-center"
          >
            <canvas
              ref={waveformCanvasRef}
              className="block h-[42px] pointer-events-none"
              style={{ width: `${Math.min(16000, trackWidthPx)}px` }}
            />
            {voiceParts.map((part, idx) => (
              <div
                key={part.id}
                style={{ left: `${part.startOffset * pxPerSec}px` }}
                className="absolute top-0 bottom-0 border-l border-amber-400/50 pointer-events-none"
              >
                <span className="block px-1 py-0.5 text-[9px] font-mono tabular-nums text-amber-300/90 bg-[#0B0D12]/80 whitespace-nowrap">
                  V{idx + 1}
                </span>
              </div>
            ))}
          </div>

          {/* Playhead Needle */}
          <div
            aria-hidden="true"
            style={{ transform: `translateX(${currentTime * pxPerSec}px)` }}
            className="absolute top-0 bottom-0 left-0 w-0.5 bg-amber-400 pointer-events-none z-20 will-change-transform"
          >
            <div className="w-2.5 h-2.5 -ml-[4px] bg-amber-400 rotate-45 -mt-1" />
          </div>
        </div>
      </div>
    </section>
  );
}
