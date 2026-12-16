import React, { useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Scissors,
  Music,
  FileText,
  Images,
} from 'lucide-react';
import { AspectRatio, StudioProject, WorkspaceTab } from '../types/studio';
import { renderStudioFrame, SceneImageCache } from '../utils/canvasRenderer';
import {
  formatTimecode,
  getCanvasDimensions,
  resolveActiveScene,
} from '../utils/timelineMath';

interface PreviewStageProps {
  project: StudioProject;
  currentTime: number;
  totalRangeDuration: number;
  isPlaying: boolean;
  isMuted: boolean;
  playRangeMode: 'mapped' | 'full';
  imageCache: SceneImageCache;
  renderTick: number;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onPrevScene: () => void;
  onNextScene: () => void;
  onToggleMute: () => void;
  onChangeAspectRatio: (ratio: AspectRatio) => void;
  onChangePlayRange: (mode: 'mapped' | 'full') => void;
  onMarkSceneOutAtPlayhead: () => void;
  onChangeTitle: (title: string) => void;
  onJumpToTab: (tab: WorkspaceTab) => void;
}

const ASPECT_OPTIONS: AspectRatio[] = ['16:9', '9:16', '1:1'];

export function PreviewStage({
  project,
  currentTime,
  totalRangeDuration,
  isPlaying,
  isMuted,
  playRangeMode,
  imageCache,
  renderTick,
  onTogglePlay,
  onSeek,
  onPrevScene,
  onNextScene,
  onToggleMute,
  onChangeAspectRatio,
  onChangePlayRange,
  onMarkSceneOutAtPlayhead,
  onChangeTitle,
  onJumpToTab,
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { width, height } = getCanvasDimensions(project.aspectRatio, '720p');
  const activeFrame = resolveActiveScene(project.scenes, currentTime);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderStudioFrame(ctx, project, currentTime, imageCache);
  }, [project, currentTime, width, height, imageCache, renderTick]);

  const handleScrubChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onSeek(Number(e.target.value));
  };

  return (
    <section
      aria-label="Video preview stage"
      className="order-1 lg:order-2 flex-1 min-w-0 flex flex-col bg-[#0B0D11]"
      data-playing={isPlaying ? 'true' : 'false'}
      data-active-scene={activeFrame.current?.index ?? 0}
    >
      {/* Top quiet stage bar with editable project title & ratio selector */}
      <div className="h-11 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#94A3B8] min-w-0 flex-1">
          <input
            type="text"
            aria-label="Project title"
            value={project.title}
            onChange={(e) => onChangeTitle(e.target.value)}
            placeholder="Untitled Video Project"
            className="min-w-0 max-w-[200px] sm:max-w-[260px] bg-transparent text-xs font-medium text-[#E2E8F0] hover:bg-white/[0.04] focus:bg-[#161922] focus:outline-none focus:ring-1 focus:ring-amber-500/60 rounded px-1.5 py-1 truncate"
          />
          <span aria-hidden="true" className="shrink-0">·</span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            Scene {activeFrame.current ? `#${String(activeFrame.current.index).padStart(3, '0')}` : '—'} / {project.scenes.length}
          </span>
          <span aria-hidden="true" className="hidden xl:inline shrink-0">·</span>
          <span className="hidden xl:inline font-mono tabular-nums whitespace-nowrap shrink-0">
            {width}×{height}
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {/* Interactive Aspect Ratio Segmented Control */}
          <div
            role="group"
            aria-label="Aspect ratio"
            className="flex items-center p-0.5 bg-[#161922] border border-white/[0.08] rounded-md"
          >
            {ASPECT_OPTIONS.map((ratio) => {
              const active = project.aspectRatio === ratio;
              return (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onChangeAspectRatio(ratio)}
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#252A38] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {ratio}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="flex-1 min-h-[240px] p-4 md:p-6 flex items-center justify-center overflow-hidden">
        {project.scenes.length === 0 ? (
          <div
            data-testid="empty-studio-guide"
            className="w-full max-w-xl rounded-lg border border-white/[0.08] bg-[#11141B] p-5 md:p-6 space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-sm md:text-base font-semibold text-[#F8FAFC]">
                Ready for a New Video Project
              </h2>
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Start any topic from scratch in three steps. Whenever you finish a video, click{' '}
                <span className="text-[#E2E8F0] font-medium">New Project</span> at the top to clear
                everything cleanly.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => onJumpToTab('voice')}
                className="rounded-md border border-white/[0.08] bg-[#161922] hover:border-amber-500/50 hover:bg-[#1B202C] p-3.5 text-left transition-colors space-y-2"
              >
                <div className="flex items-center justify-between">
                  <Music className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    {project.voiceParts.length} parts
                  </span>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    1. Add Voiceover
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5 leading-snug">
                    Upload 1 or 4–5+ audio parts in sequence
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onJumpToTab('script')}
                className="rounded-md border border-white/[0.08] bg-[#161922] hover:border-amber-500/50 hover:bg-[#1B202C] p-3.5 text-left transition-colors space-y-2"
              >
                <div className="flex items-center justify-between">
                  <FileText className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    Auto-sync
                  </span>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    2. Paste Script
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5 leading-snug">
                    Numbered lines in Bengali or English
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onJumpToTab('import')}
                className="rounded-md border border-white/[0.08] bg-[#161922] hover:border-amber-500/50 hover:bg-[#1B202C] p-3.5 text-left transition-colors space-y-2"
              >
                <div className="flex items-center justify-between">
                  <Images className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                    500+ ready
                  </span>
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#F8FAFC]">
                    3. Upload Images
                  </div>
                  <div className="text-[11px] text-[#94A3B8] mt-0.5 leading-snug">
                    Auto-matched by image number in batches
                  </div>
                </div>
              </button>
            </div>
          </div>
        ) : (
          <div
            className="relative flex items-center justify-center w-full h-full"
            style={{ maxHeight: '100%', maxWidth: '100%' }}
          >
            <canvas
              ref={canvasRef}
              width={width}
              height={height}
              data-testid="video-canvas"
              onClick={onTogglePlay}
              className="max-w-full max-h-full w-auto h-auto rounded-md border border-white/[0.09] shadow-2xl bg-[#07080B] cursor-pointer object-contain"
            />
          </div>
        )}
      </div>

      {/* Scrubber & Transport Controls */}
      <div className="shrink-0 border-t border-white/[0.08] bg-[#11141B] px-4 py-2.5 flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span
            data-testid="current-timecode"
            className="text-xs font-mono tabular-nums text-[#F8FAFC] w-14 shrink-0"
          >
            {formatTimecode(currentTime)}
          </span>
          <input
            type="range"
            aria-label="Seek timeline"
            min={0}
            max={Math.max(1, totalRangeDuration)}
            step={0.05}
            value={Math.min(currentTime, Math.max(1, totalRangeDuration))}
            onChange={handleScrubChange}
            className="flex-1 h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
          />
          <span className="text-xs font-mono tabular-nums text-[#94A3B8] w-14 text-right shrink-0">
            {formatTimecode(totalRangeDuration)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          {/* Transport Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onPrevScene}
              aria-label="Previous scene"
              className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="h-9 px-4 inline-flex items-center gap-2 rounded-md bg-[#F1F3F7] text-[#0D0F13] text-xs font-semibold hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Play</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onNextScene}
              aria-label="Next scene"
              className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute voiceover' : 'Mute voiceover'}
              className="h-9 w-9 inline-flex items-center justify-center rounded-md text-[#CBD5E1] hover:text-white hover:bg-white/[0.06] transition-colors"
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          {/* Right-side Sync & Range Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onMarkSceneOutAtPlayhead}
              title="Set current scene end time to playhead and shift next scene start"
              className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#181C26] text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Split Here</span>
            </button>

            <div
              role="group"
              aria-label="Playback range"
              className="flex items-center p-0.5 bg-[#161922] border border-white/[0.08] rounded-md"
            >
              <button
                type="button"
                onClick={() => onChangePlayRange('mapped')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  playRangeMode === 'mapped'
                    ? 'bg-[#252A38] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Mapped Scenes
              </button>
              <button
                type="button"
                onClick={() => onChangePlayRange('full')}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  playRangeMode === 'full'
                    ? 'bg-[#252A38] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                Full Audio
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
