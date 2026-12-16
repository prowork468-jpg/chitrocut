import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AspectRatio,
  AtmosphereSettings,
  CaptionSettings,
  SceneItem,
  StudioProject,
  VoicePart,
  WorkspaceTab,
} from './types/studio';
import { TopBar } from './components/TopBar';
import { LeftPanel } from './components/LeftPanel';
import { VoiceSyncStatus } from './components/VoicePartsPanel';
import { PreviewStage } from './components/PreviewStage';
import { SceneInspector } from './components/SceneInspector';
import { TimelineDock } from './components/TimelineDock';
import { ExportModal } from './components/ExportModal';
import { ResetProjectModal } from './components/ResetProjectModal';
import { SceneImageCache } from './utils/canvasRenderer';
import { analyzeAudioTrack } from './utils/audioWaveform';
import { sliceAudioPartToWavChunks } from './utils/audioChunker';
import {
  buildMasterWaveformPeaks,
  computeVoiceTimeline,
  reorderVoiceParts,
  resolveVoicePartAtTime,
  sortVoiceFiles,
} from './utils/multiAudio';
import {
  collectRevokableBlobUrls,
  createBlankProject,
} from './utils/projectReset';
import {
  autoDirectScenes,
  matchBatchImagesToScenes,
  mergeScriptIntoScenes,
  parseNumberedScript,
} from './utils/scriptParser';
import {
  AlignedAnchor,
  TimedWord,
  alignTimedWordsToScenes,
  anchorSceneAtTime,
  applyAlignedAnchors,
  distributeByPartSceneRanges,
  distributeBySpeechActivity,
  nudgeSceneTimings,
  parseTimestampedTranscriptToTimedWords,
} from './utils/speechAligner';
import { getMappedDuration, resolveActiveScene } from './utils/timelineMath';

function probeAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const done = (dur: number) => {
      audio.src = '';
      resolve(Number.isFinite(dur) && dur > 0 ? dur : 0);
    };
    const timer = window.setTimeout(() => done(0), 6000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    audio.src = url;
  });
}

function summarizeVoiceProject(
  prev: StudioProject,
  rawParts: VoicePart[],
  gapSec: number
): StudioProject {
  const summary = computeVoiceTimeline(rawParts, gapSec);
  const audioName =
    summary.parts.length === 0
      ? 'No voiceover'
      : summary.parts.length === 1
        ? summary.parts[0].name
        : `${summary.parts.length} voice parts`;
  return {
    ...prev,
    voiceGapSec: gapSec,
    voiceParts: summary.parts,
    audioDuration: summary.totalDuration,
    audioUrl: summary.parts[0]?.url ?? null,
    audioName,
  };
}

export default function App() {
  const [project, setProject] = useState<StudioProject>(() => createBlankProject());
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('scenes');
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [playRangeMode, setPlayRangeMode] = useState<'mapped' | 'full'>('mapped');
  const [scriptDraft, setScriptDraft] = useState<string>('');
  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState<boolean>(false);
  const [renderTick, setRenderTick] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);

  const [lastBatchReport, setLastBatchReport] = useState<{
    matched: number;
    created: number;
    unmatched: string[];
  } | null>(null);

  const [syncStatus, setSyncStatus] = useState<VoiceSyncStatus>({
    isSyncing: false,
    percent: 0,
    label: '',
    matchedAnchors: 0,
    error: null,
  });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number>(0);
  const lastFrameWallRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;

  const isPlayingRef = useRef<boolean>(false);
  isPlayingRef.current = isPlaying;

  const isMutedRef = useRef<boolean>(false);
  isMutedRef.current = isMuted;

  const voicePartsRef = useRef<VoicePart[]>(project.voiceParts);
  voicePartsRef.current = project.voiceParts;

  const activeVoicePartIdRef = useRef<string | null>(null);
  const pendingAudioSeekRef = useRef<number | null>(null);
  const isBufferingPartRef = useRef<boolean>(false);
  const bufferingStartWallRef = useRef<number>(0);
  const analyzingPartIdsRef = useRef<Set<string>>(new Set());
  const syncAbortRef = useRef<AbortController | null>(null);
  const lastPreloadedSceneIdxRef = useRef<number>(-1);

  const imageCache = useMemo(
    () => new SceneImageCache(64, () => setRenderTick((t) => t + 1)),
    []
  );

  // Derive combined master waveform, pause midpoints & active speech intervals from ordered voice parts
  const waveformPeaks = useMemo(
    () => buildMasterWaveformPeaks(project.voiceParts, project.audioDuration, 520),
    [project.voiceParts, project.audioDuration]
  );

  const voiceTimelineSummary = useMemo(
    () => computeVoiceTimeline(project.voiceParts, project.voiceGapSec),
    [project.voiceParts, project.voiceGapSec]
  );

  const pauseMidpoints = voiceTimelineSummary.combinedPauses;
  const speechIntervals = voiceTimelineSummary.combinedSpeechIntervals;

  // Rolling image preload around current playhead (keeps 570-image projects smooth in preview)
  useEffect(() => {
    if (project.scenes.length === 0) return;
    const active = resolveActiveScene(project.scenes, currentTime);
    const activeIdx = active.current
      ? project.scenes.findIndex((s) => s.id === active.current!.id)
      : 0;
    const clampedIdx = Math.max(0, activeIdx);
    if (Math.abs(clampedIdx - lastPreloadedSceneIdxRef.current) >= 2 || lastPreloadedSceneIdxRef.current < 0) {
      lastPreloadedSceneIdxRef.current = clampedIdx;
      imageCache.preloadAround(project.scenes, clampedIdx, 10);
    }
  }, [imageCache, project.scenes, currentTime]);

  // Analyze any newly added or initial voiceover part (waveform peaks, duration, spoken pauses, speech intervals)
  useEffect(() => {
    const pending = project.voiceParts.filter(
      (p) => p.status === 'loading' && !analyzingPartIdsRef.current.has(p.id)
    );
    if (pending.length === 0) return;

    for (const part of pending) {
      analyzingPartIdsRef.current.add(part.id);
      analyzeAudioTrack(part.url, 180)
        .then((res) => ({
          duration: res.duration,
          peaks: res.peaks,
          pauseMidpoints: res.pauseMidpoints,
          speechIntervals: res.speechIntervals,
          status: 'ready' as const,
        }))
        .catch(async () => {
          const fallbackDur = await probeAudioDuration(part.url);
          const resolvedDur = fallbackDur > 0 ? fallbackDur : part.duration;
          return {
            duration: resolvedDur,
            peaks: [],
            pauseMidpoints: [],
            speechIntervals: [],
            status: resolvedDur > 0 ? ('ready' as const) : ('error' as const),
          };
        })
        .then((analyzed) => {
          analyzingPartIdsRef.current.delete(part.id);
          setProject((prev) => {
            if (!prev.voiceParts.some((vp) => vp.id === part.id)) return prev;
            const updatedRaw = prev.voiceParts.map((vp) =>
              vp.id === part.id
                ? {
                    ...vp,
                    duration: analyzed.duration > 0 ? analyzed.duration : vp.duration,
                    peaks: analyzed.peaks,
                    pauseMidpoints: analyzed.pauseMidpoints,
                    speechIntervals: analyzed.speechIntervals,
                    status: analyzed.status,
                  }
                : vp
            );
            const summarized = summarizeVoiceProject(prev, updatedRaw, prev.voiceGapSec);

            // If all voice parts are now analyzed and existing scenes are still on untouched 3.0s defaults,
            // immediately fit them to the active speech activity so they don't overshoot or undershoot audio.
            const allReady =
              summarized.voiceParts.length > 0 &&
              summarized.voiceParts.every((vp) => vp.status === 'ready');
            const scenesUntouchedDefaults =
              summarized.scenes.length > 1 &&
              summarized.scenes[0].startTime === 0 &&
              summarized.scenes.every(
                (s) => Math.abs(s.endTime - s.startTime - 3.0) < 0.02
              );

            if (allReady && scenesUntouchedDefaults && summarized.audioDuration > 0.5) {
              const timelineInfo = computeVoiceTimeline(
                summarized.voiceParts,
                summarized.voiceGapSec
              );
              return {
                ...summarized,
                scenes: distributeBySpeechActivity(
                  summarized.scenes,
                  0,
                  summarized.audioDuration,
                  timelineInfo.combinedSpeechIntervals,
                  timelineInfo.combinedPauses,
                  0.55
                ),
              };
            }

            return summarized;
          });
        });
    }
  }, [project.voiceParts]);

  // Auto-dismiss transient feedback notices
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const mappedDuration = useMemo(
    () => getMappedDuration(project.scenes),
    [project.scenes]
  );

  const totalRangeDuration =
    playRangeMode === 'mapped'
      ? Math.max(1, mappedDuration)
      : Math.max(1, mappedDuration, project.audioDuration);

  // Sync the hidden <audio> element to whichever voice part covers global timeSec
  const syncAudioToGlobalTime = useCallback((timeSec: number, shouldPlay: boolean) => {
    const audio = audioRef.current;
    if (!audio) return;
    const resolved = resolveVoicePartAtTime(voicePartsRef.current, timeSec);

    if (!resolved.part) {
      isBufferingPartRef.current = false;
      if (!audio.paused) audio.pause();
      return;
    }

    audio.muted = isMutedRef.current;
    if (activeVoicePartIdRef.current !== resolved.part.id) {
      activeVoicePartIdRef.current = resolved.part.id;
      pendingAudioSeekRef.current = resolved.localTime;
      isBufferingPartRef.current = true;
      bufferingStartWallRef.current = performance.now();
      audio.src = resolved.part.url;
      audio.load();
      try {
        if (audio.readyState >= 1) {
          audio.currentTime = resolved.localTime;
          pendingAudioSeekRef.current = null;
          if (audio.readyState >= 2) {
            isBufferingPartRef.current = false;
          }
        }
      } catch {
        // will seek on loadedmetadata
      }
    } else if (Math.abs(audio.currentTime - resolved.localTime) > 0.16) {
      try {
        if (audio.readyState >= 1) {
          audio.currentTime = resolved.localTime;
          pendingAudioSeekRef.current = null;
        } else {
          pendingAudioSeekRef.current = resolved.localTime;
        }
      } catch {
        pendingAudioSeekRef.current = resolved.localTime;
      }
    }

    if (shouldPlay && audio.paused) {
      audio.play().catch(() => {
        // Browser may block autoplay audio; release buffering lock so wall-clock fallback works
        isBufferingPartRef.current = false;
      });
    }
  }, []);

  // Playback loop synced strictly to active audio clock across multi-part voiceovers
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      isBufferingPartRef.current = false;
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      return;
    }

    syncAudioToGlobalTime(currentTimeRef.current, true);
    lastFrameWallRef.current = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameWallRef.current) / 1000);
      lastFrameWallRef.current = now;

      const audio = audioRef.current;
      const parts = voicePartsRef.current;
      const curSeg = resolveVoicePartAtTime(parts, currentTimeRef.current);

      let nextTime: number;
      const audioReadyForClock =
        curSeg.part &&
        activeVoicePartIdRef.current === curSeg.part.id &&
        audio &&
        !audio.paused &&
        !audio.ended &&
        audio.readyState >= 2 &&
        pendingAudioSeekRef.current === null;

      if (audioReadyForClock) {
        isBufferingPartRef.current = false;
        nextTime = curSeg.part!.startOffset + audio!.currentTime;
      } else if (
        curSeg.part &&
        isBufferingPartRef.current &&
        audio &&
        audio.readyState < 2 &&
        now - bufferingStartWallRef.current < 600
      ) {
        // Hold visual clock briefly while switching voice parts so visuals never run ahead of audio
        nextTime = currentTimeRef.current;
      } else {
        isBufferingPartRef.current = false;
        nextTime = currentTimeRef.current + dt;
      }

      if (nextTime >= totalRangeDuration) {
        currentTimeRef.current = totalRangeDuration;
        setCurrentTime(totalRangeDuration);
        setIsPlaying(false);
        if (audio && !audio.paused) audio.pause();
        return;
      }

      const nextSeg = resolveVoicePartAtTime(parts, nextTime);
      if (!nextSeg.part) {
        if (audio && !audio.paused) audio.pause();
      } else if (
        activeVoicePartIdRef.current !== nextSeg.part.id ||
        (audio && audio.paused && curSeg.inGap)
      ) {
        syncAudioToGlobalTime(nextTime, true);
      }

      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, totalRangeDuration, syncAudioToGlobalTime]);

  // Keep mute synced during playback
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(
        0,
        Math.min(timeSec, Math.max(totalRangeDuration, project.audioDuration))
      );
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      syncAudioToGlobalTime(clamped, isPlayingRef.current);
      const resolved = resolveActiveScene(project.scenes, clamped);
      if (resolved.current) {
        setSelectedSceneId(resolved.current.id);
      }
    },
    [project.scenes, project.audioDuration, totalRangeDuration, syncAudioToGlobalTime]
  );

  const handleSeekToVoicePart = useCallback(
    (startOffset: number) => {
      if (startOffset >= mappedDuration - 0.1) {
        setPlayRangeMode('full');
      }
      handleSeek(startOffset);
    },
    [mappedDuration, handleSeek]
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && currentTimeRef.current >= totalRangeDuration - 0.05) {
        currentTimeRef.current = 0;
        setCurrentTime(0);
        syncAudioToGlobalTime(0, false);
      }
      return !prev;
    });
  }, [totalRangeDuration, syncAudioToGlobalTime]);

  const handleSelectScene = useCallback(
    (scene: SceneItem) => {
      setSelectedSceneId(scene.id);
      const dur = Math.max(0.2, scene.endTime - scene.startTime);
      const settledOffset =
        scene.index === 1
          ? 0
          : Math.min(scene.transitionDuration + 0.1, dur * 0.45);
      const targetTime = Math.round((scene.startTime + settledOffset) * 100) / 100;
      currentTimeRef.current = targetTime;
      setCurrentTime(targetTime);
      syncAudioToGlobalTime(targetTime, isPlayingRef.current);
    },
    [syncAudioToGlobalTime]
  );

  const handlePrevScene = useCallback(() => {
    const idx = project.scenes.findIndex((s) => s.id === selectedSceneId);
    const target = idx > 0 ? project.scenes[idx - 1] : project.scenes[0];
    if (target) handleSelectScene(target);
  }, [project.scenes, selectedSceneId, handleSelectScene]);

  const handleNextScene = useCallback(() => {
    const idx = project.scenes.findIndex((s) => s.id === selectedSceneId);
    const target =
      idx >= 0 && idx < project.scenes.length - 1
        ? project.scenes[idx + 1]
        : project.scenes[project.scenes.length - 1];
    if (target) handleSelectScene(target);
  }, [project.scenes, selectedSceneId, handleSelectScene]);

  // Keyboard shortcuts (Space, ArrowLeft, ArrowRight)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isExportOpen || isResetModalOpen) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handlePrevScene();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleNextScene();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handlePrevScene, handleNextScene, isExportOpen, isResetModalOpen]);

  const selectedScene = useMemo(
    () =>
      project.scenes.find((s) => s.id === selectedSceneId) ??
      project.scenes[0] ??
      null,
    [project.scenes, selectedSceneId]
  );

  const handleUpdateScene = useCallback(
    (sceneId: string, patch: Partial<SceneItem>) => {
      setProject((prev) => ({
        ...prev,
        scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
      }));
    },
    []
  );

  const handleDeleteScene = useCallback((sceneId: string) => {
    setProject((prev) => {
      const nextScenes = prev.scenes.filter((s) => s.id !== sceneId);
      setSelectedSceneId((cur) => (cur === sceneId ? nextScenes[0]?.id ?? null : cur));
      return { ...prev, scenes: nextScenes };
    });
  }, []);

  const handleAddScene = useCallback(() => {
    setProject((prev) => {
      const nextIdx = prev.scenes.reduce((m, s) => Math.max(m, s.index), 0) + 1;
      const lastEnd = prev.scenes.reduce((m, s) => Math.max(m, s.endTime), 0);
      const newScene: SceneItem = {
        id: `scene-${nextIdx}-${Date.now()}`,
        index: nextIdx,
        text: '',
        imageUrl: null,
        imageName: null,
        startTime: Math.round(lastEnd * 100) / 100,
        endTime: Math.round((lastEnd + 3.0) * 100) / 100,
        motion: 'zoom-in',
        motionIntensity: 0.14,
        transition: 'crossfade',
        transitionDuration: 0.55,
        accentGlow: false,
      };
      setSelectedSceneId(newScene.id);
      return { ...prev, scenes: [...prev.scenes, newScene] };
    });
    setNotice('Added a new scene to the timeline.');
  }, []);

  const handleApplyStyleToAll = useCallback((template: SceneItem) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => ({
        ...s,
        motion: template.motion,
        motionIntensity: template.motionIntensity,
        transition: template.transition,
        transitionDuration: template.transitionDuration,
      })),
    }));
    setNotice(`Applied ${template.motion} + ${template.transition} to all scenes.`);
  }, []);

  const handleMarkSceneOutAtPlayhead = useCallback(() => {
    const t = Math.round(currentTimeRef.current * 100) / 100;
    setProject((prev) => {
      const idx = prev.scenes.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return prev;
      const cur = prev.scenes[idx];
      if (t <= cur.startTime + 0.3) return prev;
      const updated = [...prev.scenes];
      updated[idx] = { ...cur, endTime: t };
      if (idx + 1 < updated.length) {
        const next = updated[idx + 1];
        updated[idx + 1] = {
          ...next,
          startTime: t,
          endTime: Math.max(t + 0.5, next.endTime),
        };
      }
      return { ...prev, scenes: updated };
    });
    setNotice(`Set Scene #${selectedScene?.index ?? ''} out-point to ${t.toFixed(1)}s.`);
  }, [selectedSceneId, selectedScene]);

  const handleBatchUploadImages = useCallback(
    (files: FileList, mode: 'by-number' | 'append-sequential') => {
      const imageFiles = Array.from(files).filter((f) =>
        f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name)
      );
      if (imageFiles.length === 0) {
        setNotice('No image files found in that selection.');
        return;
      }

      const uploads = imageFiles.map((file) => ({
        name: file.name,
        url: URL.createObjectURL(file),
      }));

      setProject((prev) => {
        const result = matchBatchImagesToScenes(prev.scenes, uploads, mode);
        setLastBatchReport({
          matched: result.matchedCount,
          created: result.createdCount,
          unmatched: result.unmatchedFiles,
        });
        if (prev.scenes.length === 0 && result.updatedScenes[0]) {
          setSelectedSceneId(result.updatedScenes[0].id);
        }
        return { ...prev, scenes: result.updatedScenes };
      });
      setNotice(`Processed ${imageFiles.length} uploaded image(s).`);
    },
    []
  );

  const handleAddVoiceParts = useCallback(
    (files: FileList, replaceAll: boolean) => {
      const audioFiles = Array.from(files).filter(
        (f) =>
          f.type.startsWith('audio/') ||
          /\.(wav|mp3|m4a|ogg|aac|flac|webm|opus)$/i.test(f.name)
      );
      if (audioFiles.length === 0) {
        setNotice('No audio files found. Please select WAV, MP3, M4A, or OGG files.');
        return;
      }

      const sorted = sortVoiceFiles(audioFiles);
      const stamp = Date.now();
      const createdParts: VoicePart[] = sorted.map((file, idx) => ({
        id: `voice-part-${stamp}-${idx}`,
        name: file.name,
        url: URL.createObjectURL(file),
        duration: 0,
        startOffset: 0,
        endOffset: 0,
        peaks: [],
        pauseMidpoints: [],
        status: 'loading',
      }));

      setIsPlaying(false);
      if (replaceAll) {
        activeVoicePartIdRef.current = null;
        pendingAudioSeekRef.current = null;
        currentTimeRef.current = 0;
        setCurrentTime(0);
      }

      setProject((prev) => {
        const nextRaw = replaceAll
          ? createdParts
          : [...prev.voiceParts, ...createdParts];
        return summarizeVoiceProject(prev, nextRaw, prev.voiceGapSec);
      });

      setNotice(
        replaceAll
          ? `Loaded ${createdParts.length} voiceover part(s).`
          : `Added ${createdParts.length} voiceover part(s) to playback sequence.`
      );
    },
    []
  );

  const handleReorderVoicePart = useCallback((fromIndex: number, toIndex: number) => {
    activeVoicePartIdRef.current = null;
    setProject((prev) => {
      const reordered = reorderVoiceParts(prev.voiceParts, fromIndex, toIndex);
      return summarizeVoiceProject(prev, reordered, prev.voiceGapSec);
    });
  }, []);

  const handleRemoveVoicePart = useCallback((partId: string) => {
    setIsPlaying(false);
    activeVoicePartIdRef.current = null;
    setProject((prev) => {
      const target = prev.voiceParts.find((p) => p.id === partId);
      if (target?.url.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
      }
      const remaining = prev.voiceParts.filter((p) => p.id !== partId);
      return summarizeVoiceProject(prev, remaining, prev.voiceGapSec);
    });
    setNotice('Removed voiceover part from sequence.');
  }, []);

  const handleClearAllVoiceParts = useCallback(() => {
    setIsPlaying(false);
    activeVoicePartIdRef.current = null;
    pendingAudioSeekRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setProject((prev) => {
      for (const p of prev.voiceParts) {
        if (p.url.startsWith('blob:')) URL.revokeObjectURL(p.url);
      }
      return summarizeVoiceProject(prev, [], prev.voiceGapSec);
    });
    setCurrentTime(0);
    setNotice('Cleared all voiceover parts.');
  }, []);

  const handleChangeVoiceGap = useCallback((gapSec: number) => {
    setProject((prev) => summarizeVoiceProject(prev, prev.voiceParts, gapSec));
  }, []);

  const handleUpdatePartStartScene = useCallback(
    (partId: string, startSceneIndex: number | undefined) => {
      setProject((prev) => ({
        ...prev,
        voiceParts: prev.voiceParts.map((vp) =>
          vp.id === partId ? { ...vp, startSceneIndex } : vp
        ),
      }));
    },
    []
  );

  const handleApplyScript = useCallback(() => {
    const parsed = parseNumberedScript(scriptDraft);
    if (parsed.length === 0) {
      setNotice('Paste at least one numbered script line first.');
      return;
    }
    const hasExplicitTimestamps = parsed.some(
      (line) => line.startTime !== undefined && line.endTime !== undefined
    );
    let autoDistributed = false;
    setProject((prev) => {
      let merged = mergeScriptIntoScenes(prev.scenes, parsed);
      if (!hasExplicitTimestamps && prev.audioDuration > 0.5 && merged.length > 0) {
        const timelineInfo = computeVoiceTimeline(prev.voiceParts, prev.voiceGapSec);
        const hasPinned = prev.voiceParts.some(
          (vp) => typeof vp.startSceneIndex === 'number' && vp.startSceneIndex > 0
        );
        merged = hasPinned
          ? distributeByPartSceneRanges(
              merged,
              prev.voiceParts,
              timelineInfo.combinedSpeechIntervals,
              timelineInfo.combinedPauses
            )
          : distributeBySpeechActivity(
              merged,
              0,
              prev.audioDuration,
              timelineInfo.combinedSpeechIntervals,
              timelineInfo.combinedPauses,
              0.55
            );
        autoDistributed = true;
      }
      if (prev.scenes.length === 0 && merged[0]) {
        setSelectedSceneId(merged[0].id);
      }
      return { ...prev, scenes: merged };
    });
    setNotice(
      autoDistributed
        ? `Merged ${parsed.length} lines & fitted to voiceover. Click "Listen & Sync Audio (AI)" for exact spoken timestamps.`
        : `Merged ${parsed.length} numbered script line(s) onto timeline.`
    );
  }, [scriptDraft]);

  const handleAutoSyncTimings = useCallback(
    (startSec: number, endSec: number) => {
      setProject((prev) => {
        const hasPinned =
          startSec <= 0.1 &&
          Math.abs(endSec - prev.audioDuration) <= 1.0 &&
          prev.voiceParts.some(
            (vp) => typeof vp.startSceneIndex === 'number' && vp.startSceneIndex > 0
          );
        const synced = hasPinned
          ? distributeByPartSceneRanges(
              prev.scenes,
              prev.voiceParts,
              speechIntervals,
              pauseMidpoints
            )
          : distributeBySpeechActivity(
              prev.scenes,
              startSec,
              endSec,
              speechIntervals,
              pauseMidpoints,
              0.55
            );
        return { ...prev, scenes: synced };
      });
      setNotice(
        `Speech-pace synced ${project.scenes.length} scenes across ${startSec.toFixed(1)}s – ${endSec.toFixed(1)}s using ${speechIntervals.length} active speech segments.`
      );
    },
    [speechIntervals, pauseMidpoints, project.scenes.length]
  );

  const handleNudgeTimings = useCallback((offsetSec: number) => {
    setProject((prev) => ({
      ...prev,
      scenes: nudgeSceneTimings(prev.scenes, offsetSec, 0),
    }));
    const sign = offsetSec > 0 ? '+' : '';
    setNotice(`Shifted all scene timings by ${sign}${offsetSec.toFixed(1)}s.`);
  }, []);

  const handleAnchorSelectedSceneHere = useCallback(() => {
    if (!selectedScene) return;
    const targetSec = Math.round(currentTimeRef.current * 100) / 100;
    setProject((prev) => ({
      ...prev,
      scenes: anchorSceneAtTime(
        prev.scenes,
        selectedScene.id,
        targetSec,
        Math.max(prev.audioDuration, getMappedDuration(prev.scenes)),
        speechIntervals,
        pauseMidpoints
      ),
    }));
    setNotice(
      `Locked Scene #${selectedScene.index} to ${targetSec.toFixed(1)}s and re-synced all following scenes.`
    );
  }, [selectedScene, speechIntervals, pauseMidpoints]);

  const handleCancelAiVoiceSync = useCallback(() => {
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    setSyncStatus((prev) => ({
      ...prev,
      isSyncing: false,
      label: '',
    }));
    setNotice('AI Voice Sync cancelled.');
  }, []);

  const handleStartAiVoiceSync = useCallback(async () => {
    if (project.scenes.length === 0) {
      setNotice('Add your numbered script scenes before running AI Voice Sync.');
      return;
    }
    if (project.voiceParts.length === 0) {
      setNotice('Upload your voiceover audio parts before running AI Voice Sync.');
      return;
    }
    if (project.voiceParts.some((vp) => vp.status === 'loading')) {
      setNotice('Wait a moment for voiceover audio analysis to finish.');
      return;
    }

    setIsPlaying(false);
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;

    const scenesSnapshot = project.scenes;
    const partsSnapshot = project.voiceParts;
    const totalAudioDur = Math.max(1, project.audioDuration);
    const intervalsSnapshot = speechIntervals;
    const pausesSnapshot = pauseMidpoints;

    setSyncStatus({
      isSyncing: true,
      percent: 2,
      label: `Slicing ${partsSnapshot.length} voiceover part(s) into speech chunks...`,
      matchedAnchors: 0,
      error: null,
    });

    let latestAnchors: AlignedAnchor[] = [];

    try {
      const queuedChunks: Array<{
        chunk: Awaited<ReturnType<typeof sliceAudioPartToWavChunks>>[number];
        partLabel: string;
        partId: string;
      }> = [];

      for (let pIdx = 0; pIdx < partsSnapshot.length; pIdx++) {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const part = partsSnapshot[pIdx];
        setSyncStatus({
          isSyncing: true,
          percent: Math.min(12, Math.round(((pIdx + 1) / partsSnapshot.length) * 12)),
          label: `Decoding Voice Part ${pIdx + 1}/${partsSnapshot.length}...`,
          matchedAnchors: 0,
          error: null,
        });

        const partChunks = await sliceAudioPartToWavChunks(
          part.url,
          part.id,
          pIdx,
          part.startOffset,
          part.pauseMidpoints,
          210
        );
        partChunks.forEach((chunk) => {
          queuedChunks.push({
            chunk,
            partLabel: `V${pIdx + 1}`,
            partId: part.id,
          });
        });
      }

      if (queuedChunks.length === 0) {
        throw new Error('Could not decode any audio chunks from the uploaded voiceover.');
      }

      const scriptLines = scenesSnapshot
        .filter((s) => s.text.trim().length > 0)
        .map((s) => ({ index: s.index, text: s.text }));

      const lastScriptSceneIndex =
        scriptLines.length > 0 ? scriptLines[scriptLines.length - 1].index : -1;

      const hasPinnedParts = partsSnapshot.some(
        (vp) => typeof vp.startSceneIndex === 'number' && vp.startSceneIndex > 0
      );

      const allTimedWords: TimedWord[] = [];
      const timedWordsByPart = new Map<string, TimedWord[]>();

      const computeCurrentAnchors = (): AlignedAnchor[] => {
        if (!hasPinnedParts) {
          return alignTimedWordsToScenes(allTimedWords, scriptLines);
        }
        const pinnedSorted = [...partsSnapshot]
          .filter((vp) => typeof vp.startSceneIndex === 'number' && vp.startSceneIndex > 0)
          .sort((a, b) => a.startOffset - b.startOffset);
        const combined: AlignedAnchor[] = [];
        for (let p = 0; p < pinnedSorted.length; p++) {
          const part = pinnedSorted[p];
          const startIdx = part.startSceneIndex!;
          const nextStart = pinnedSorted[p + 1]?.startSceneIndex;
          const endIdx =
            part.endSceneIndex ??
            (nextStart ? nextStart - 1 : scenesSnapshot[scenesSnapshot.length - 1].index);
          const partWords = timedWordsByPart.get(part.id) ?? [];
          if (partWords.length === 0) continue;
          const partLines = scriptLines.filter(
            (l) => l.index >= startIdx && l.index <= endIdx
          );
          if (partLines.length === 0) continue;
          combined.push(...alignTimedWordsToScenes(partWords, partLines));
        }
        return combined.length > 0
          ? combined
          : alignTimedWordsToScenes(allTimedWords, scriptLines);
      };

      const sleepAbortable = (ms: number) =>
        new Promise<void>((resolve, reject) => {
          if (controller.signal.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          const timer = window.setTimeout(() => {
            controller.signal.removeEventListener('abort', onAbort);
            resolve();
          }, ms);
          const onAbort = () => {
            window.clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          };
          controller.signal.addEventListener('abort', onAbort, { once: true });
        });

      // Process 1 whole voice part (~3.5 min) at a time sequentially so Free Tier RPM limits are never burst
      for (let qIdx = 0; qIdx < queuedChunks.length; qIdx++) {
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const item = queuedChunks[qIdx];
        const pct = 12 + Math.round((qIdx / queuedChunks.length) * 84);

        let transcript = '';
        for (let retry = 0; retry < 3; retry++) {
          setSyncStatus({
            isSyncing: true,
            percent: pct,
            label: `Listening to ${item.partLabel} (${qIdx + 1}/${queuedChunks.length}) — extracting timestamps...`,
            matchedAnchors: latestAnchors.length,
            error: null,
          });

          const response = await fetch('/api/align-audio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              audioBase64: item.chunk.base64Wav,
              mimeType: 'audio/wav',
              chunkDurationSec: item.chunk.durationSec,
            }),
          });

          const payload = (await response.json().catch(() => ({}))) as {
            transcript?: string;
            error?: string;
            retryAfterSec?: number | null;
          };

          if (response.status === 429 && retry < 2) {
            const waitSec = Math.max(
              8,
              Math.min(70, (typeof payload.retryAfterSec === 'number' ? payload.retryAfterSec : 25) + 2)
            );
            for (let rem = waitSec; rem > 0; rem--) {
              setSyncStatus({
                isSyncing: true,
                percent: pct,
                label: `Rate limit pause — resuming ${item.partLabel} automatically in ${rem}s...`,
                matchedAnchors: latestAnchors.length,
                error: null,
              });
              await sleepAbortable(1000);
            }
            continue;
          }

          if (!response.ok) {
            throw new Error(
              payload.error ||
                `Audio transcription failed on ${item.partLabel} (HTTP ${response.status}).`
            );
          }

          transcript = typeof payload.transcript === 'string' ? payload.transcript : '';
          break;
        }

        if (transcript.trim()) {
          const chunkWords = parseTimestampedTranscriptToTimedWords(
            transcript,
            item.chunk.globalStartSec,
            item.chunk.globalEndSec,
            intervalsSnapshot
          );
          allTimedWords.push(...chunkWords);
          const bucket = timedWordsByPart.get(item.partId) ?? [];
          bucket.push(...chunkWords);
          timedWordsByPart.set(item.partId, bucket);
        }

        latestAnchors = computeCurrentAnchors();

        // Progressive timeline update after every voice part
        if (latestAnchors.length > 0) {
          const snapshotAnchors = [...latestAnchors];
          setProject((prev) => {
            const aligned = applyAlignedAnchors(
              prev.scenes,
              snapshotAnchors,
              totalAudioDur,
              intervalsSnapshot,
              pausesSnapshot
            );
            return { ...prev, scenes: aligned.scenes };
          });
        }

        // Early stop if every script scene (including the final scene) has already been matched
        const matchedFinalScene =
          lastScriptSceneIndex > 0 &&
          latestAnchors.some((a) => a.sceneIndex === lastScriptSceneIndex);
        if (
          !hasPinnedParts &&
          matchedFinalScene &&
          latestAnchors.length >= Math.max(1, Math.floor(scriptLines.length * 0.7))
        ) {
          break;
        }
      }

      // Final full-timeline alignment pass (computed synchronously so status & notice get exact anchor count)
      const finalAligned = applyAlignedAnchors(
        scenesSnapshot,
        latestAnchors,
        totalAudioDur,
        intervalsSnapshot,
        pausesSnapshot
      );
      const finalAnchoredCount = finalAligned.anchoredCount;

      setProject((prev) => {
        if (prev.scenes.length === scenesSnapshot.length) {
          return { ...prev, scenes: finalAligned.scenes };
        }
        const reAligned = applyAlignedAnchors(
          prev.scenes,
          latestAnchors,
          totalAudioDur,
          intervalsSnapshot,
          pausesSnapshot
        );
        return { ...prev, scenes: reAligned.scenes };
      });

      setSyncStatus({
        isSyncing: false,
        percent: 100,
        label: 'Synced',
        matchedAnchors: finalAnchoredCount,
        error: null,
      });
      setNotice(
        finalAnchoredCount > 0
          ? `AI Voice Sync locked ${finalAnchoredCount} of ${scenesSnapshot.length} scenes to exact spoken audio.`
          : `Synced ${scenesSnapshot.length} scenes using speech-activity intervals.`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setSyncStatus({
          isSyncing: false,
          percent: 0,
          label: '',
          matchedAnchors: latestAnchors.length,
          error: null,
        });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unexpected error while syncing voiceover.';
      setSyncStatus({
        isSyncing: false,
        percent: 0,
        label: '',
        matchedAnchors: latestAnchors.length,
        error: message,
      });
    } finally {
      if (syncAbortRef.current === controller) {
        syncAbortRef.current = null;
      }
    }
  }, [project.scenes, project.voiceParts, project.audioDuration, speechIntervals, pauseMidpoints]);

  const handleAutoDirectAll = useCallback(() => {
    setProject((prev) => ({
      ...prev,
      scenes: autoDirectScenes(prev.scenes),
    }));
    setNotice('Applied varied Ken Burns motions and transitions across all scenes.');
  }, []);

  const handleUpdateAtmosphere = useCallback(
    (patch: Partial<AtmosphereSettings>) => {
      setProject((prev) => ({
        ...prev,
        atmosphere: { ...prev.atmosphere, ...patch },
      }));
    },
    []
  );

  const handleUpdateCaptions = useCallback((patch: Partial<CaptionSettings>) => {
    setProject((prev) => ({
      ...prev,
      captions: { ...prev.captions, ...patch },
    }));
  }, []);

  const handleChangeAspectRatio = useCallback((aspectRatio: AspectRatio) => {
    setProject((prev) => ({ ...prev, aspectRatio }));
  }, []);

  const handleChangeTitle = useCallback((title: string) => {
    setProject((prev) => ({ ...prev, title }));
  }, []);

  const handleResetProject = useCallback(
    (nextTitle: string) => {
      syncAbortRef.current?.abort();
      syncAbortRef.current = null;
      setIsPlaying(false);
      activeVoicePartIdRef.current = null;
      pendingAudioSeekRef.current = null;
      isBufferingPartRef.current = false;
      lastPreloadedSceneIdxRef.current = -1;
      analyzingPartIdsRef.current.clear();

      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      }

      imageCache.clear();
      setProject((prev) => {
        for (const url of collectRevokableBlobUrls(prev)) {
          URL.revokeObjectURL(url);
        }
        return createBlankProject(nextTitle || undefined, prev.aspectRatio);
      });

      setSelectedSceneId(null);
      setScriptDraft('');
      setLastBatchReport(null);
      setSyncStatus({
        isSyncing: false,
        percent: 0,
        label: '',
        matchedAnchors: 0,
        error: null,
      });
      currentTimeRef.current = 0;
      setCurrentTime(0);
      setPlayRangeMode('mapped');
      setActiveTab('scenes');
      setIsResetModalOpen(false);
      setNotice('Workspace cleared. Ready for your new video project.');
    },
    [imageCache]
  );

  const handleImportProjectJson = useCallback((jsonText: string) => {
    try {
      const parsed = JSON.parse(jsonText) as Partial<StudioProject>;
      if (!parsed || !Array.isArray(parsed.scenes)) {
        throw new Error('Invalid project structure');
      }
      const migratedVoiceParts: VoicePart[] = Array.isArray(parsed.voiceParts)
        ? parsed.voiceParts
        : parsed.audioUrl
          ? [
              {
                id: 'voice-part-migrated-1',
                name: parsed.audioName ?? 'voiceover.wav',
                url: parsed.audioUrl,
                duration: parsed.audioDuration ?? 0,
                startOffset: 0,
                endOffset: parsed.audioDuration ?? 0,
                peaks: [],
                pauseMidpoints: [],
                status: 'loading',
              },
            ]
          : [];
      const baseProject: StudioProject = {
        ...createBlankProject(),
        ...parsed,
        scenes: parsed.scenes,
        voiceGapSec: typeof parsed.voiceGapSec === 'number' ? parsed.voiceGapSec : 0.25,
        voiceParts: migratedVoiceParts,
      };
      activeVoicePartIdRef.current = null;
      setProject(summarizeVoiceProject(baseProject, migratedVoiceParts, baseProject.voiceGapSec));
      setSelectedSceneId(parsed.scenes[0]?.id ?? null);
      setScriptDraft(
        parsed.scenes.map((s) => `${s.index}. ${s.text}`).join('\n')
      );
      setCurrentTime(0);
      setNotice(`Loaded project "${baseProject.title}" (${baseProject.scenes.length} scenes).`);
    } catch {
      setNotice('Could not load project file: invalid JSON format.');
    }
  }, []);

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-[#0D0F13] text-[#F1F3F7]">
      {/* Hidden synchronized multi-part voiceover element */}
      <audio
        ref={audioRef}
        preload="auto"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (pendingAudioSeekRef.current !== null) {
            try {
              el.currentTime = Math.min(
                pendingAudioSeekRef.current,
                Number.isFinite(el.duration) ? el.duration : pendingAudioSeekRef.current
              );
            } catch {
              // ignore
            }
            pendingAudioSeekRef.current = null;
          }
          if (isPlayingRef.current && el.paused) {
            el.play().catch(() => {
              isBufferingPartRef.current = false;
            });
          }
        }}
        onCanPlay={(e) => {
          isBufferingPartRef.current = false;
          const el = e.currentTarget;
          if (isPlayingRef.current && el.paused) {
            el.play().catch(() => {});
          }
        }}
        onEnded={() => {
          if (!isPlayingRef.current) return;
          const activePart = voicePartsRef.current.find(
            (p) => p.id === activeVoicePartIdRef.current
          );
          if (activePart && currentTimeRef.current < activePart.endOffset) {
            const handoffTime = Math.min(totalRangeDuration, activePart.endOffset + 0.01);
            currentTimeRef.current = handoffTime;
            setCurrentTime(handoffTime);
          }
        }}
        className="hidden"
      />

      {/* Top Navigation Bar */}
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onRequestReset={() => {
          setIsPlaying(false);
          setIsResetModalOpen(true);
        }}
        onOpenExport={() => {
          setIsPlaying(false);
          setIsExportOpen(true);
        }}
      />

      {/* Transient non-intrusive feedback notice */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-52 right-6 z-40 rounded-md border border-amber-500/40 bg-[#181C26] px-3.5 py-2 text-xs text-[#F8FAFC] shadow-xl"
        >
          {notice}
        </div>
      )}

      {/* Main 3-Column Studio Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        <LeftPanel
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          project={project}
          selectedSceneId={selectedScene?.id ?? null}
          currentTime={currentTime}
          scriptDraft={scriptDraft}
          pauseCount={pauseMidpoints.length}
          syncStatus={syncStatus}
          lastBatchReport={lastBatchReport}
          onChangeScriptDraft={setScriptDraft}
          onSelectScene={handleSelectScene}
          onAddScene={handleAddScene}
          onBatchUploadImages={handleBatchUploadImages}
          onAddVoiceParts={handleAddVoiceParts}
          onReorderVoicePart={handleReorderVoicePart}
          onRemoveVoicePart={handleRemoveVoicePart}
          onClearAllVoiceParts={handleClearAllVoiceParts}
          onChangeVoiceGap={handleChangeVoiceGap}
          onUpdatePartStartScene={handleUpdatePartStartScene}
          onSeekToTime={handleSeekToVoicePart}
          onApplyScript={handleApplyScript}
          onStartAiVoiceSync={handleStartAiVoiceSync}
          onCancelAiVoiceSync={handleCancelAiVoiceSync}
          onAutoSyncTimings={handleAutoSyncTimings}
          onNudgeTimings={handleNudgeTimings}
          onAnchorSelectedSceneHere={handleAnchorSelectedSceneHere}
          onAutoDirectAll={handleAutoDirectAll}
          onUpdateAtmosphere={handleUpdateAtmosphere}
          onUpdateCaptions={handleUpdateCaptions}
        />

        <PreviewStage
          project={project}
          currentTime={currentTime}
          totalRangeDuration={totalRangeDuration}
          isPlaying={isPlaying}
          isMuted={isMuted}
          playRangeMode={playRangeMode}
          imageCache={imageCache}
          renderTick={renderTick}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onPrevScene={handlePrevScene}
          onNextScene={handleNextScene}
          onToggleMute={() => setIsMuted((m) => !m)}
          onChangeAspectRatio={handleChangeAspectRatio}
          onChangePlayRange={setPlayRangeMode}
          onMarkSceneOutAtPlayhead={handleMarkSceneOutAtPlayhead}
          onChangeTitle={handleChangeTitle}
          onJumpToTab={setActiveTab}
        />

        <SceneInspector
          scene={selectedScene}
          totalScenes={project.scenes.length}
          onUpdateScene={handleUpdateScene}
          onDeleteScene={handleDeleteScene}
          onApplyStyleToAll={handleApplyStyleToAll}
        />
      </main>

      {/* Bottom Multi-Track Timeline Dock */}
      <TimelineDock
        scenes={project.scenes}
        selectedSceneId={selectedScene?.id ?? null}
        currentTime={currentTime}
        audioDuration={project.audioDuration}
        audioName={project.audioName}
        voiceParts={project.voiceParts}
        waveformPeaks={waveformPeaks}
        pauseMidpoints={pauseMidpoints}
        onSelectScene={handleSelectScene}
        onSeek={handleSeek}
        onOpenVoiceTab={() => setActiveTab('voice')}
      />

      {/* Export Video & Subtitle Modal */}
      <ExportModal
        isOpen={isExportOpen}
        project={project}
        onClose={() => setIsExportOpen(false)}
        onImportProjectJson={handleImportProjectJson}
      />

      {/* One-Click New Project / Reset Workspace Modal */}
      <ResetProjectModal
        isOpen={isResetModalOpen}
        sceneCount={project.scenes.length}
        imageCount={project.scenes.filter((s) => Boolean(s.imageUrl)).length}
        voicePartCount={project.voiceParts.length}
        onCancel={() => setIsResetModalOpen(false)}
        onConfirmReset={handleResetProject}
      />
    </div>
  );
}
