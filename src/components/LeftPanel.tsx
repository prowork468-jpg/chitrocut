import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  FolderUp,
  Music,
  Wand2,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Square,
  Crosshair,
} from 'lucide-react';
import {
  AtmosphereSettings,
  CaptionPosition,
  CaptionSettings,
  CaptionStylePreset,
  ColorGrade,
  SceneItem,
  StudioProject,
  WorkspaceTab,
} from '../types/studio';
import { formatTimecode, getMappedDuration } from '../utils/timelineMath';
import { VoicePartsPanel, VoiceSyncStatus } from './VoicePartsPanel';

interface LeftPanelProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  project: StudioProject;
  selectedSceneId: string | null;
  currentTime: number;
  scriptDraft: string;
  pauseCount: number;
  syncStatus: VoiceSyncStatus;
  lastBatchReport: {
    matched: number;
    created: number;
    unmatched: string[];
  } | null;
  onChangeScriptDraft: (val: string) => void;
  onSelectScene: (scene: SceneItem) => void;
  onAddScene: () => void;
  onBatchUploadImages: (
    files: FileList,
    mode: 'by-number' | 'append-sequential'
  ) => void;
  onAddVoiceParts: (files: FileList, replaceAll: boolean) => void;
  onReorderVoicePart: (fromIndex: number, toIndex: number) => void;
  onRemoveVoicePart: (partId: string) => void;
  onClearAllVoiceParts: () => void;
  onChangeVoiceGap: (gapSec: number) => void;
  onUpdatePartStartScene: (partId: string, startSceneIndex: number | undefined) => void;
  onSeekToTime: (timeSec: number) => void;
  onApplyScript: () => void;
  onStartAiVoiceSync: () => void;
  onCancelAiVoiceSync: () => void;
  onAutoSyncTimings: (startSec: number, endSec: number) => void;
  onNudgeTimings: (offsetSec: number) => void;
  onAnchorSelectedSceneHere: () => void;
  onAutoDirectAll: () => void;
  onUpdateAtmosphere: (patch: Partial<AtmosphereSettings>) => void;
  onUpdateCaptions: (patch: Partial<CaptionSettings>) => void;
}

const SCENES_PER_PAGE = 50;

export function LeftPanel({
  activeTab,
  onSelectTab,
  project,
  selectedSceneId,
  currentTime,
  scriptDraft,
  pauseCount,
  syncStatus,
  lastBatchReport,
  onChangeScriptDraft,
  onSelectScene,
  onAddScene,
  onBatchUploadImages,
  onAddVoiceParts,
  onReorderVoicePart,
  onRemoveVoicePart,
  onClearAllVoiceParts,
  onChangeVoiceGap,
  onUpdatePartStartScene,
  onSeekToTime,
  onApplyScript,
  onStartAiVoiceSync,
  onCancelAiVoiceSync,
  onAutoSyncTimings,
  onNudgeTimings,
  onAnchorSelectedSceneHere,
  onAutoDirectAll,
  onUpdateAtmosphere,
  onUpdateCaptions,
}: LeftPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sceneFilter, setSceneFilter] = useState<'all' | 'matched' | 'missing'>('all');
  const [page, setPage] = useState(0);
  const [matchMode, setMatchMode] = useState<'by-number' | 'append-sequential'>('by-number');
  const [syncStart, setSyncStart] = useState(0);
  const [syncEnd, setSyncEnd] = useState(() => {
    const initial = project.audioDuration > 0 ? project.audioDuration : getMappedDuration(project.scenes);
    return Math.max(10, Math.round(initial * 10) / 10);
  });
  const [isDragOver, setIsDragOver] = useState(false);

  // Keep syncEnd updated automatically whenever a new voiceover's duration arrives
  useEffect(() => {
    if (project.audioDuration > 0) {
      setSyncEnd(Math.round(project.audioDuration * 10) / 10);
    } else if (project.scenes.length === 0) {
      setSyncStart(0);
      setSyncEnd(60);
    }
  }, [project.audioDuration, project.scenes.length]);

  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const matchedImagesCount = useMemo(
    () => project.scenes.filter((s) => Boolean(s.imageUrl)).length,
    [project.scenes]
  );

  const filteredScenes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return project.scenes.filter((s) => {
      if (sceneFilter === 'matched' && !s.imageUrl) return false;
      if (sceneFilter === 'missing' && s.imageUrl) return false;
      if (!q) return true;
      return (
        String(s.index).includes(q) ||
        s.text.toLowerCase().includes(q) ||
        (s.imageName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [project.scenes, searchQuery, sceneFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredScenes.length / SCENES_PER_PAGE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleScenes = filteredScenes.slice(
    safePage * SCENES_PER_PAGE,
    (safePage + 1) * SCENES_PER_PAGE
  );

  const handleDropFiles = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onBatchUploadImages(e.dataTransfer.files, matchMode);
    }
  };

  return (
    <aside
      aria-label="Studio tools panel"
      className="order-2 lg:order-1 w-full lg:w-80 xl:w-[340px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#11141B] flex flex-col overflow-hidden"
    >
      {/* Mobile-only workspace tab bar (cleanly below video stage, no header clipping) */}
      <div
        role="tablist"
        aria-label="Mobile workspace sections"
        className="md:hidden grid grid-cols-5 border-b border-white/[0.08] bg-[#14171F] shrink-0"
      >
        {(
          [
            ['scenes', 'Scenes'],
            ['voice', 'Voice'],
            ['import', 'Images'],
            ['script', 'Script'],
            ['look', 'Look'],
          ] as const
        ).map(([id, label]) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectTab(id)}
              className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-amber-500 text-[#F8FAFC]'
                  : 'border-transparent text-[#94A3B8]'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* TAB: MULTI-PART VOICEOVER */}
      {activeTab === 'voice' && (
        <VoicePartsPanel
          voiceParts={project.voiceParts}
          sceneCount={project.scenes.length}
          totalDuration={project.audioDuration}
          voiceGapSec={project.voiceGapSec}
          pauseCount={pauseCount}
          syncStatus={syncStatus}
          onAddVoiceParts={onAddVoiceParts}
          onReorderVoicePart={onReorderVoicePart}
          onRemoveVoicePart={onRemoveVoicePart}
          onClearAllVoiceParts={onClearAllVoiceParts}
          onChangeVoiceGap={onChangeVoiceGap}
          onUpdatePartStartScene={onUpdatePartStartScene}
          onSeekToPart={onSeekToTime}
          onStartAiVoiceSync={onStartAiVoiceSync}
          onCancelAiVoiceSync={onCancelAiVoiceSync}
          onJumpToScriptSync={() => onSelectTab('script')}
        />
      )}
      {/* TAB 1: SCENES LIST (Optimized for 500+ scenes) */}
      {activeTab === 'scenes' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-3.5 border-b border-white/[0.06] space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-[#94A3B8]">
                <span className="font-semibold text-[#F8FAFC] font-mono tabular-nums">
                  {project.scenes.length}
                </span>{' '}
                scenes <span aria-hidden="true">·</span>{' '}
                <span className="font-mono tabular-nums">
                  {matchedImagesCount} matched
                </span>
              </div>
              <button
                type="button"
                onClick={onAddScene}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/[0.1] bg-[#181C26] text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Scene</span>
              </button>
            </div>

            <div className="relative">
              <Search
                className="h-3.5 w-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter scenes by number or caption"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(0);
                }}
                placeholder="Search #number or Bengali text..."
                className="w-full rounded-md border border-white/[0.08] bg-[#161922] pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
              />
            </div>

            <div
              role="group"
              aria-label="Filter scene image status"
              className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#161922] border border-white/[0.06]"
            >
              {(
                [
                  ['all', `All (${project.scenes.length})`],
                  ['matched', `Ready (${matchedImagesCount})`],
                  ['missing', `Missing (${project.scenes.length - matchedImagesCount})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setSceneFilter(id);
                    setPage(0);
                  }}
                  className={`py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    sceneFilter === id
                      ? 'bg-[#252A38] text-[#F8FAFC]'
                      : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {project.scenes.length === 0 ? (
              <div className="p-5 text-center space-y-3">
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  No scenes yet. Paste your numbered script or upload numbered images to build your
                  timeline.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectTab('script')}
                    className="rounded-md bg-[#F1F3F7] px-2.5 py-2 text-xs font-semibold text-[#0D0F13] hover:bg-white transition-colors"
                  >
                    Paste Script
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTab('import')}
                    className="rounded-md border border-white/[0.12] bg-[#181C26] px-2.5 py-2 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors"
                  >
                    Upload Images
                  </button>
                </div>
              </div>
            ) : visibleScenes.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#94A3B8]">
                No scenes match your current filter.
              </div>
            ) : (
              visibleScenes.map((scene) => {
                const active = scene.id === selectedSceneId;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    onClick={() => onSelectScene(scene)}
                    className={`w-full px-3.5 py-2.5 flex items-start gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-amber-400 ${
                      active
                        ? 'bg-[#1D2230]'
                        : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div
                      className={`w-16 aspect-video shrink-0 rounded overflow-hidden border bg-[#161922] flex items-center justify-center ${
                        active ? 'border-amber-400' : 'border-white/[0.08]'
                      }`}
                    >
                      {scene.imageUrl ? (
                        <img
                          src={scene.imageUrl}
                          alt={`Scene ${scene.index}`}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-[#64748B]">
                          #{scene.index}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                        <span className={active ? 'text-amber-400 font-semibold' : 'text-[#CBD5E1]'}>
                          #{String(scene.index).padStart(3, '0')}
                        </span>
                        <span className="text-[#94A3B8]">
                          {formatTimecode(scene.startTime)} – {formatTimecode(scene.endTime)}
                        </span>
                      </div>
                      <p className="text-xs text-[#F1F3F7] line-clamp-2 leading-snug">
                        {scene.text || 'Untitled scene'}
                      </p>
                      <div className="text-[11px] text-[#64748B] truncate">
                        {scene.motion} <span aria-hidden="true">·</span> {scene.transition}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {totalPages > 1 && (
            <div className="p-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#94A3B8]">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2.5 py-1 rounded border border-white/[0.08] disabled:opacity-40 hover:bg-white/[0.05]"
              >
                Prev
              </button>
              <span className="font-mono tabular-nums">
                Page {safePage + 1} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="px-2.5 py-1 rounded border border-white/[0.08] disabled:opacity-40 hover:bg-white/[0.05]"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BATCH IMPORT (Built for 500+ Images in Batches + Voiceover) */}
      {activeTab === 'import' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              Batch Image Upload (500+ Ready)
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
              Upload your numbered images all at once or in multiple batches (e.g., 1–100, 101–200, up to 500+). Leading numbers like <span className="font-mono text-[#E2E8F0]">021.jpg</span> or <span className="font-mono text-[#E2E8F0]">505_scene.png</span> auto-match their script scene.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="match-mode-select" className="block text-xs font-medium text-[#CBD5E1]">
              Matching Mode
            </label>
            <select
              id="match-mode-select"
              value={matchMode}
              onChange={(e) =>
                setMatchMode(e.target.value as 'by-number' | 'append-sequential')
              }
              className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-amber-500/70"
            >
              <option value="by-number">Match by filename number (001, 021, 500...)</option>
              <option value="append-sequential">Append sequentially after last scene</option>
            </select>
          </div>

          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDropFiles}
            className={`rounded-md border border-dashed p-5 text-center transition-colors space-y-3 ${
              isDragOver
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-white/[0.16] bg-[#161922]/70'
            }`}
          >
            <Upload className="h-6 w-6 text-amber-400 mx-auto" aria-hidden="true" />
            <div className="text-xs text-[#CBD5E1]">
              Drag and drop image batches here
            </div>
            <div className="flex flex-col sm:flex-row lg:flex-col gap-2">
              <input
                ref={filesInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onBatchUploadImages(e.target.files, matchMode);
                  }
                  e.target.value = '';
                }}
                className="hidden"
                aria-label="Select multiple image files"
              />
              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#F1F3F7] px-3 py-2 text-xs font-semibold text-[#0D0F13] hover:bg-white transition-colors"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Select Image Batch</span>
              </button>

              <input
                ref={folderInputRef}
                type="file"
                accept="image/*"
                multiple
                {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onBatchUploadImages(e.target.files, matchMode);
                  }
                  e.target.value = '';
                }}
                className="hidden"
                aria-label="Upload entire image folder"
              />
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-white/[0.12] bg-[#181C26] px-3 py-2 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors"
              >
                <FolderUp className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Upload Whole Folder</span>
              </button>
            </div>
          </div>

          {/* Match Status Summary */}
          <div className="text-xs text-[#94A3B8] space-y-2 border-t border-white/[0.06] pt-4">
            <div className="flex items-center justify-between">
              <span>Images Matched</span>
              <span className="font-mono tabular-nums text-[#F8FAFC]">
                {matchedImagesCount} / {project.scenes.length}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#1B202C] overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{
                  width: `${
                    project.scenes.length > 0
                      ? Math.round((matchedImagesCount / project.scenes.length) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>

            {lastBatchReport && (
              <div className="pt-2 space-y-1">
                <div className="flex items-center gap-1.5 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Matched {lastBatchReport.matched} images ({lastBatchReport.created} new scenes).
                  </span>
                </div>
                {lastBatchReport.unmatched.length > 0 && (
                  <div className="flex items-start gap-1.5 text-amber-300">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Skipped {lastBatchReport.unmatched.length} file(s) with no scene number.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Voiceover Track Shortcut */}
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                Multi-Part Voiceover ({project.voiceParts.length})
              </h3>
              <p className="mt-1 text-xs text-[#94A3B8] font-mono truncate">
                {formatTimecode(project.audioDuration)} total · {pauseCount} pauses detected
              </p>
            </div>
            <input
              ref={audioInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.m4a,.ogg,.aac,.flac,.webm"
              multiple
              onChange={(e) => {
                if (e.target.files?.length) {
                  onAddVoiceParts(e.target.files, false);
                  onSelectTab('voice');
                }
                e.target.value = '';
              }}
              className="hidden"
              aria-label="Add voiceover audio files"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.12] bg-[#181C26] px-2.5 py-2 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors whitespace-nowrap"
              >
                <Music className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Add Voice Parts</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('voice')}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.12] bg-[#181C26] px-2.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-[#222736] transition-colors whitespace-nowrap"
              >
                <span>Manage Order</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SCRIPT & AUTO-SYNC */}
      {activeTab === 'script' && (
        <div className="flex-1 flex flex-col overflow-hidden p-4 space-y-4">
          <div className="shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                Numbered Script & Auto-Sync
              </h2>
              {scriptDraft.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeScriptDraft('')}
                  className="text-[11px] text-[#94A3B8] hover:text-red-400 transition-colors"
                >
                  Clear Text
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
              Paste lines like <span className="font-mono text-[#E2E8F0]">1. text</span> or with times <span className="font-mono text-[#E2E8F0]">1 | 00:00 - 00:03 | text</span>. Existing images stay linked by scene number.
            </p>
          </div>

          <div className="flex-1 min-h-[160px] flex flex-col">
            <label htmlFor="bulk-script-textarea" className="sr-only">
              Numbered script lines
            </label>
            <textarea
              id="bulk-script-textarea"
              value={scriptDraft}
              onChange={(e) => onChangeScriptDraft(e.target.value)}
              placeholder={"1. প্রথম দৃশ্যের কথা...\n2. দ্বিতীয় দৃশ্যের কথা...\n3. তৃতীয় দৃশ্যের কথা..."}
              className="flex-1 w-full rounded-md border border-white/[0.1] bg-[#161922] p-3 text-xs leading-relaxed text-[#F8FAFC] font-sans focus:outline-none focus:border-amber-500/70 resize-none"
            />
          </div>

          <div className="shrink-0 space-y-3 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={onApplyScript}
              className="w-full rounded-md bg-[#F1F3F7] px-3 py-2 text-xs font-semibold text-[#0D0F13] hover:bg-white transition-colors"
            >
              Apply Script to Timeline
            </button>

            {/* Primary True Audio-Listening Sync */}
            {syncStatus.isSyncing ? (
              <div className="rounded-md border border-amber-500/30 bg-[#161922] p-2.5 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#F8FAFC] truncate">{syncStatus.label}</span>
                  <span className="font-mono tabular-nums text-amber-400 shrink-0">
                    {syncStatus.percent}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#252A38] overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-200"
                    style={{ width: `${syncStatus.percent}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={onCancelAiVoiceSync}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-200 hover:bg-red-500/20"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Stop Voice Sync</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={project.scenes.length === 0 || project.voiceParts.length === 0}
                onClick={onStartAiVoiceSync}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Listen & Sync Audio to Script (AI)</span>
              </button>
            )}

            {syncStatus.error && (
              <p className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/20 rounded px-2.5 py-1.5 leading-snug">
                {syncStatus.error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sync-start-sec" className="block text-[11px] text-[#94A3B8] mb-1">
                  Sync From (s)
                </label>
                <input
                  id="sync-start-sec"
                  type="number"
                  min={0}
                  step={0.5}
                  value={syncStart}
                  onChange={(e) => setSyncStart(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F8FAFC]"
                />
              </div>
              <div>
                <label htmlFor="sync-end-sec" className="block text-[11px] text-[#94A3B8] mb-1">
                  Sync To (s)
                </label>
                <input
                  id="sync-end-sec"
                  type="number"
                  min={1}
                  step={0.5}
                  value={syncEnd}
                  onChange={(e) => setSyncEnd(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F8FAFC]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={project.scenes.length === 0}
                onClick={() => onAutoSyncTimings(syncStart, Math.max(syncStart + 2, syncEnd))}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-[#181C26] px-2.5 py-1.5 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Wand2 className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Speech-Pace Sync</span>
              </button>

              <button
                type="button"
                disabled={project.scenes.length === 0}
                onClick={onAutoDirectAll}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-[#181C26] px-2.5 py-1.5 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                <span>Auto-Vary Motion</span>
              </button>
            </div>

            {/* Fine-Tune Offset & Playhead Anchor */}
            {project.scenes.length > 0 && (
              <div className="pt-2 border-t border-white/[0.06] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                  <span>Shift All Timings</span>
                  <div className="flex items-center gap-1 font-mono tabular-nums">
                    {([-0.5, -0.1, 0.1, 0.5] as const).map((delta) => (
                      <button
                        key={delta}
                        type="button"
                        onClick={() => onNudgeTimings(delta)}
                        className="px-1.5 py-0.5 rounded border border-white/[0.1] bg-[#161922] text-[#E2E8F0] hover:bg-[#222736]"
                      >
                        {delta > 0 ? `+${delta}s` : `${delta}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {selectedSceneId && (
                  <button
                    type="button"
                    onClick={onAnchorSelectedSceneHere}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD5E1] hover:text-white hover:bg-[#222736] transition-colors"
                  >
                    <Crosshair className="h-3 w-3 text-amber-400" aria-hidden="true" />
                    <span>
                      Anchor Selected Scene at {formatTimecode(currentTime)} & Re-Sync Rest
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: LOOK, ATMOSPHERIC ELEMENTS & CAPTIONS */}
      {activeTab === 'look' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Atmospheric Elements */}
          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              Atmosphere & Visual Elements
            </h2>

            <div>
              <label htmlFor="color-grade-select" className="block text-xs text-[#94A3B8] mb-1.5">
                Color Grade
              </label>
              <select
                id="color-grade-select"
                value={project.atmosphere.colorGrade}
                onChange={(e) =>
                  onUpdateAtmosphere({ colorGrade: e.target.value as ColorGrade })
                }
                className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="warm-historical">Warm Historical</option>
                <option value="original">Original Artwork</option>
                <option value="moonlit-noir">Moonlit Noir</option>
                <option value="sepia-archive">Sepia Archive</option>
              </select>
            </div>

            <div className="space-y-2 pt-1">
              {(
                [
                  ['lampGlow', 'Warm Oil-Lamp Glow'],
                  ['dustMotes', 'Floating Golden Dust'],
                  ['embers', 'Rising Fire Embers'],
                  ['letterbox', 'Cinematic Letterbox Bars'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer py-0.5"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={project.atmosphere[key]}
                    onChange={(e) => onUpdateAtmosphere({ [key]: e.target.checked })}
                    className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-2.5 pt-1">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="vignette-slider" className="text-[#94A3B8]">
                    Vignette Depth
                  </label>
                  <span className="font-mono tabular-nums text-[#E2E8F0]">
                    {Math.round(project.atmosphere.vignette * 100)}%
                  </span>
                </div>
                <input
                  id="vignette-slider"
                  type="range"
                  min={0}
                  max={0.85}
                  step={0.05}
                  value={project.atmosphere.vignette}
                  onChange={(e) =>
                    onUpdateAtmosphere({ vignette: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="grain-slider" className="text-[#94A3B8]">
                    Film Grain
                  </label>
                  <span className="font-mono tabular-nums text-[#E2E8F0]">
                    {Math.round(project.atmosphere.filmGrain * 100)}%
                  </span>
                </div>
                <input
                  id="grain-slider"
                  type="range"
                  min={0}
                  max={0.4}
                  step={0.02}
                  value={project.atmosphere.filmGrain}
                  onChange={(e) =>
                    onUpdateAtmosphere({ filmGrain: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Captions Studio */}
          <div className="space-y-3 pt-4 border-t border-white/[0.06]">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              Bengali Captions
            </h2>

            <div className="space-y-2">
              <label className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer">
                <span>Show Synced Captions</span>
                <input
                  type="checkbox"
                  checked={project.captions.enabled}
                  onChange={(e) => onUpdateCaptions({ enabled: e.target.checked })}
                  className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer">
                <span>Active Word Highlight</span>
                <input
                  type="checkbox"
                  checked={project.captions.wordHighlight}
                  onChange={(e) =>
                    onUpdateCaptions({ wordHighlight: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-[#CBD5E1] cursor-pointer">
                <span>Show Scene # Stamp</span>
                <input
                  type="checkbox"
                  checked={project.captions.showSceneNumber}
                  onChange={(e) =>
                    onUpdateCaptions({ showSceneNumber: e.target.checked })
                  }
                  className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
                />
              </label>
            </div>

            <div>
              <label htmlFor="caption-preset-select" className="block text-xs text-[#94A3B8] mb-1.5">
                Caption Style
              </label>
              <select
                id="caption-preset-select"
                value={project.captions.preset}
                onChange={(e) =>
                  onUpdateCaptions({ preset: e.target.value as CaptionStylePreset })
                }
                className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="cinematic">Cinematic Gradient Scrim</option>
                <option value="editorial-bar">Editorial Lower-Third Bar</option>
                <option value="bold-box">Bold Boxed Subtitle</option>
                <option value="minimal-shadow">Minimal Shadow</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="caption-font-select" className="block text-xs text-[#94A3B8] mb-1">
                  Typography
                </label>
                <select
                  id="caption-font-select"
                  value={project.captions.fontFamily}
                  onChange={(e) =>
                    onUpdateCaptions({ fontFamily: e.target.value as 'serif' | 'sans' })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2 py-1.5 text-xs text-[#F8FAFC]"
                >
                  <option value="serif">Noto Serif Bengali</option>
                  <option value="sans">Hind Siliguri</option>
                </select>
              </div>
              <div>
                <label htmlFor="caption-pos-select" className="block text-xs text-[#94A3B8] mb-1">
                  Position
                </label>
                <select
                  id="caption-pos-select"
                  value={project.captions.position}
                  onChange={(e) =>
                    onUpdateCaptions({ position: e.target.value as CaptionPosition })
                  }
                  className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2 py-1.5 text-xs text-[#F8FAFC]"
                >
                  <option value="bottom">Bottom</option>
                  <option value="center">Center</option>
                  <option value="top">Top</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label htmlFor="caption-size-slider" className="text-[#94A3B8]">
                  Caption Size
                </label>
                <span className="font-mono tabular-nums text-[#E2E8F0]">
                  {project.captions.fontSize}px
                </span>
              </div>
              <input
                id="caption-size-slider"
                type="range"
                min={26}
                max={54}
                step={2}
                value={project.captions.fontSize}
                onChange={(e) =>
                  onUpdateCaptions({ fontSize: Number(e.target.value) })
                }
                className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
