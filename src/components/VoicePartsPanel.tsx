import React, { useRef, useState } from 'react';
import {
  Music,
  Upload,
  ArrowUp,
  ArrowDown,
  Trash2,
  RefreshCw,
  Wand2,
  Square,
} from 'lucide-react';
import { VoicePart } from '../types/studio';
import { formatTimecode } from '../utils/timelineMath';

export interface VoiceSyncStatus {
  isSyncing: boolean;
  percent: number;
  label: string;
  matchedAnchors: number;
  error: string | null;
}

interface VoicePartsPanelProps {
  voiceParts: VoicePart[];
  sceneCount: number;
  totalDuration: number;
  voiceGapSec: number;
  pauseCount: number;
  syncStatus: VoiceSyncStatus;
  onAddVoiceParts: (files: FileList, replaceAll: boolean) => void;
  onReorderVoicePart: (fromIndex: number, toIndex: number) => void;
  onRemoveVoicePart: (partId: string) => void;
  onClearAllVoiceParts: () => void;
  onChangeVoiceGap: (gapSec: number) => void;
  onUpdatePartStartScene: (partId: string, startSceneIndex: number | undefined) => void;
  onSeekToPart: (startOffset: number) => void;
  onStartAiVoiceSync: () => void;
  onCancelAiVoiceSync: () => void;
  onJumpToScriptSync: () => void;
}

const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.ogg,.aac,.flac,.webm,.opus';

export function VoicePartsPanel({
  voiceParts,
  sceneCount,
  totalDuration,
  voiceGapSec,
  pauseCount,
  syncStatus,
  onAddVoiceParts,
  onReorderVoicePart,
  onRemoveVoicePart,
  onClearAllVoiceParts,
  onChangeVoiceGap,
  onUpdatePartStartScene,
  onSeekToPart,
  onStartAiVoiceSync,
  onCancelAiVoiceSync,
  onJumpToScriptSync,
}: VoicePartsPanelProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddVoiceParts(e.dataTransfer.files, false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-5">
      <div>
        <h2 className="text-sm font-semibold text-[#F8FAFC]">
          Multi-Part Voiceover
        </h2>
        <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
          Upload all 4–5 voiceover segments at once or one by one. Files are sorted by number and
          stitched seamlessly in playback, voice alignment, and video export.
        </p>
      </div>

      {/* Drag & Drop + Multi-File Upload Controls */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`rounded-md border border-dashed p-4 text-center transition-colors space-y-3 ${
          isDragOver
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-white/[0.16] bg-[#161922]/70'
        }`}
      >
        <Music className="h-6 w-6 text-amber-400 mx-auto" aria-hidden="true" />
        <div className="text-xs text-[#CBD5E1]">
          Drop WAV, MP3, or M4A voice parts here
        </div>

        <div className="space-y-2">
          <input
            ref={addInputRef}
            type="file"
            accept={AUDIO_ACCEPT}
            multiple
            onChange={(e) => {
              if (e.target.files?.length) {
                onAddVoiceParts(e.target.files, false);
              }
              e.target.value = '';
            }}
            className="hidden"
            aria-label="Add multiple voiceover audio parts"
            data-testid="add-voice-parts-input"
          />
          <button
            type="button"
            onClick={() => addInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#F1F3F7] px-3 py-2 text-xs font-semibold text-[#0D0F13] hover:bg-white transition-colors"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Voice Parts (Part 1, 2, 3, 4, 5...)</span>
          </button>

          <input
            ref={replaceInputRef}
            type="file"
            accept={AUDIO_ACCEPT}
            multiple
            onChange={(e) => {
              if (e.target.files?.length) {
                onAddVoiceParts(e.target.files, true);
              }
              e.target.value = '';
            }}
            className="hidden"
            aria-label="Replace all voiceover audio parts"
          />
          <button
            type="button"
            onClick={() => replaceInputRef.current?.click()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-white/[0.12] bg-[#181C26] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-[#222736] transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Replace All With New Parts</span>
          </button>
        </div>
      </div>

      {/* Summary & Gap Setting */}
      <div className="space-y-3 pt-3 border-t border-white/[0.06]">
        <div className="flex items-center justify-between text-xs text-[#94A3B8]">
          <span className="font-mono tabular-nums text-[#F8FAFC]">
            {voiceParts.length} {voiceParts.length === 1 ? 'part' : 'parts'} ·{' '}
            {formatTimecode(totalDuration)}
          </span>
          <span className="font-mono tabular-nums">{pauseCount} pauses</span>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="voice-gap-slider" className="text-[#94A3B8]">
              Gap Between Parts
            </label>
            <span className="font-mono tabular-nums text-[#E2E8F0]">
              {voiceGapSec.toFixed(2)}s
            </span>
          </div>
          <input
            id="voice-gap-slider"
            type="range"
            min={0}
            max={2}
            step={0.05}
            value={voiceGapSec}
            onChange={(e) => onChangeVoiceGap(Number(e.target.value))}
            className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
          />
        </div>
      </div>

      {/* Direct AI Voice-to-Script Alignment Action */}
      {voiceParts.length > 0 && (
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          {syncStatus.isSyncing ? (
            <div className="rounded-md border border-amber-500/30 bg-[#161922] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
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
                className="w-full inline-flex items-center justify-center gap-1.5 rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-200 hover:bg-red-500/20"
              >
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Stop Sync</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={sceneCount > 0 ? onStartAiVoiceSync : onJumpToScriptSync}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-amber-500 px-3 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-amber-400 transition-colors"
            >
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {sceneCount > 0
                  ? `Listen & Auto-Sync ${sceneCount} Scenes`
                  : 'Paste Script to Sync Voiceover'}
              </span>
            </button>
          )}

          {syncStatus.error && (
            <p className="text-[11px] text-red-300 bg-red-500/10 border border-red-500/20 rounded px-2.5 py-1.5 leading-snug">
              {syncStatus.error}
            </p>
          )}
        </div>
      )}

      {/* Ordered Voice Parts List */}
      <div className="space-y-2 pt-3 border-t border-white/[0.06]">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-medium text-[#CBD5E1]">
            Playback Sequence
          </div>
          {voiceParts.length > 0 && (
            <button
              type="button"
              onClick={onClearAllVoiceParts}
              className="text-[11px] text-[#94A3B8] hover:text-red-400 transition-colors"
            >
              Clear All
            </button>
          )}
        </div>

        {voiceParts.length === 0 ? (
          <div className="rounded-md border border-white/[0.08] bg-[#161922] p-4 text-center space-y-2">
            <p className="text-xs text-[#94A3B8]">
              No voiceover parts loaded yet. Add your audio segments above.
            </p>
          </div>
        ) : (
          <div className="space-y-2" data-testid="voice-parts-list">
            {voiceParts.map((part, idx) => (
              <div
                key={part.id}
                className="rounded-md border border-white/[0.08] bg-[#161922] p-2.5 space-y-2"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSeekToPart(part.startOffset)}
                    className="flex-1 min-w-0 text-left hover:opacity-90 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400 rounded"
                  >
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-amber-400 shrink-0">
                        Part {idx + 1}
                      </span>
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#F1F3F7] truncate">{part.name}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                      <span>
                        {formatTimecode(part.startOffset)}–{formatTimecode(part.endOffset)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {part.status === 'loading'
                          ? 'Analyzing...'
                          : formatTimecode(part.duration)}
                      </span>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderVoicePart(idx, idx - 1)}
                      aria-label={`Move Part ${idx + 1} up`}
                      className="h-6 w-6 inline-flex items-center justify-center rounded text-[#94A3B8] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 transition-colors"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === voiceParts.length - 1}
                      onClick={() => onReorderVoicePart(idx, idx + 1)}
                      aria-label={`Move Part ${idx + 1} down`}
                      className="h-6 w-6 inline-flex items-center justify-center rounded text-[#94A3B8] hover:text-white hover:bg-white/[0.06] disabled:opacity-30 transition-colors"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveVoicePart(part.id)}
                      aria-label={`Remove Part ${idx + 1}: ${part.name}`}
                      className="h-6 w-6 inline-flex items-center justify-center rounded text-[#94A3B8] hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Optional Per-Part Scene Start Pinning (ideal for 5-part 570-scene projects) */}
                {sceneCount > 0 && (
                  <div className="pt-1.5 border-t border-white/[0.05] flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                    <label htmlFor={`part-start-scene-${part.id}`}>
                      Starts at Scene # (optional)
                    </label>
                    <input
                      id={`part-start-scene-${part.id}`}
                      type="number"
                      min={1}
                      max={sceneCount}
                      value={part.startSceneIndex ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        if (!raw) {
                          onUpdatePartStartScene(part.id, undefined);
                        } else {
                          const num = Math.max(1, Math.min(sceneCount, parseInt(raw, 10) || 1));
                          onUpdatePartStartScene(part.id, num);
                        }
                      }}
                      placeholder="Auto"
                      className="w-16 rounded border border-white/[0.1] bg-[#11141B] px-2 py-0.5 text-right font-mono tabular-nums text-[11px] text-[#F8FAFC] placeholder:text-[#64748B]"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
