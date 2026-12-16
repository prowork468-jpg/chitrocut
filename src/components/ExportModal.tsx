import React, { useRef, useState } from 'react';
import { X, Download, FileText, Save, FolderOpen, Square } from 'lucide-react';
import { ExportOptions, StudioProject } from '../types/studio';
import { formatTimecode, getMappedDuration } from '../utils/timelineMath';
import { generateSrtContent } from '../utils/scriptParser';
import { sanitizeFilenameSlug } from '../utils/projectReset';
import { exportProjectVideo, ExportProgress } from '../utils/videoExporter';

interface ExportModalProps {
  isOpen: boolean;
  project: StudioProject;
  onClose: () => void;
  onImportProjectJson: (jsonText: string) => void;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ExportModal({
  isOpen,
  project,
  onClose,
  onImportProjectJson,
}: ExportModalProps) {
  const [resolution, setResolution] = useState<'720p' | '1080p'>('720p');
  const [fps, setFps] = useState<24 | 30>(30);
  const [rangeMode, setRangeMode] = useState<'mapped' | 'full'>('mapped');
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const mappedDur = getMappedDuration(project.scenes);
  const fullDur = Math.max(mappedDur, project.audioDuration);
  const canRender = project.scenes.length > 0 || project.voiceParts.length > 0;
  const slug = sanitizeFilenameSlug(project.title);

  const handleStartExport = async () => {
    if (!canRender) {
      setErrorMsg('Add at least one scene or voiceover part before rendering.');
      return;
    }
    setErrorMsg(null);
    setDoneMessage(null);
    setIsExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const options: ExportOptions = { resolution, fps, rangeMode };

    try {
      const { blob, filename } = await exportProjectVideo(
        project,
        options,
        (p) => setProgress(p),
        controller.signal
      );
      const ext = filename.endsWith('.mp4') ? 'mp4' : 'webm';
      const namedFile = `${slug}-${resolution}.${ext}`;
      triggerDownload(blob, namedFile);
      setDoneMessage(`Downloaded ${namedFile} (${(blob.size / (1024 * 1024)).toFixed(1)} MB)`);
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') {
        setErrorMsg('Export cancelled.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to encode video in this browser.'
        );
      }
    } finally {
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortRef.current?.abort();
  };

  const handleDownloadSrt = () => {
    const srt = generateSrtContent(project.scenes);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    triggerDownload(blob, `${slug}-captions.srt`);
  };

  const handleDownloadProjectJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], {
      type: 'application/json',
    });
    triggerDownload(blob, `${slug}-project.json`);
  };

  const handleLoadJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportProjectJson(text);
    e.target.value = '';
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-lg rounded-lg border border-white/[0.12] bg-[#14171F] shadow-2xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <h2 id="export-modal-title" className="text-base font-semibold text-[#F8FAFC]">
              Export Video & Subtitles
            </h2>
            <p className="text-xs text-[#94A3B8] mt-0.5 font-mono tabular-nums">
              {project.aspectRatio} · {project.scenes.length} scenes · {formatTimecode(mappedDur)} mapped
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!isExporting) onClose();
            }}
            disabled={isExporting}
            aria-label="Close export modal"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#94A3B8] hover:text-white hover:bg-white/[0.06] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Settings Body */}
        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="export-res" className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                Resolution
              </label>
              <select
                id="export-res"
                disabled={isExporting}
                value={resolution}
                onChange={(e) => setResolution(e.target.value as '720p' | '1080p')}
                className="w-full rounded-md border border-white/[0.1] bg-[#1B1F2A] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="720p">720p HD (Fast)</option>
                <option value="1080p">1080p Full HD</option>
              </select>
            </div>
            <div>
              <label htmlFor="export-fps" className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
                Frame Rate
              </label>
              <select
                id="export-fps"
                disabled={isExporting}
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as 24 | 30)}
                className="w-full rounded-md border border-white/[0.1] bg-[#1B1F2A] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value={30}>30 fps (Smooth)</option>
                <option value={24}>24 fps (Cinema)</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
              Export Duration Range
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setRangeMode('mapped')}
                className={`px-3 py-2 rounded-md border text-xs text-left transition-colors ${
                  rangeMode === 'mapped'
                    ? 'border-amber-500 bg-amber-500/10 text-[#F8FAFC]'
                    : 'border-white/[0.1] bg-[#1B1F2A] text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <div className="font-medium">Mapped Scenes</div>
                <div className="font-mono tabular-nums text-[11px] text-[#94A3B8]">
                  00:00.0 – {formatTimecode(mappedDur)}
                </div>
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setRangeMode('full')}
                className={`px-3 py-2 rounded-md border text-xs text-left transition-colors ${
                  rangeMode === 'full'
                    ? 'border-amber-500 bg-amber-500/10 text-[#F8FAFC]'
                    : 'border-white/[0.1] bg-[#1B1F2A] text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <div className="font-medium">Full Voiceover</div>
                <div className="font-mono tabular-nums text-[11px] text-[#94A3B8]">
                  00:00.0 – {formatTimecode(fullDur)}
                </div>
              </button>
            </div>
          </div>

          {/* Progress Bar */}
          {isExporting && progress && (
            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#E2E8F0]">
                  {progress.phase === 'preparing'
                    ? 'Preparing artwork & audio...'
                    : progress.phase === 'finalizing'
                    ? 'Finalizing video file...'
                    : 'Rendering frames with voiceover...'}
                </span>
                <span className="font-mono tabular-nums text-amber-400">
                  {progress.percent}% ({formatTimecode(progress.currentSec)})
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#1E2330] overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
              {errorMsg}
            </p>
          )}

          {doneMessage && (
            <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-md px-3 py-2">
              {doneMessage}
            </p>
          )}

          {/* Primary Render Action */}
          <div className="pt-1 flex items-center gap-2.5">
            {!isExporting ? (
              <button
                type="button"
                disabled={!canRender}
                onClick={handleStartExport}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-md bg-amber-500 px-4 py-2.5 text-xs font-semibold text-[#0B0D12] hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>
                  {canRender ? 'Render & Download Video' : 'Add Scenes or Voiceover First'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelExport}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-md border border-red-500/40 bg-red-500/15 px-4 py-2.5 text-xs font-semibold text-red-200 hover:bg-red-500/25 transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Stop Render</span>
              </button>
            )}
          </div>

          {/* Secondary Utility Exports */}
          <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleDownloadSrt}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/[0.1] bg-[#1B1F2A] text-xs text-[#CBD5E1] hover:text-white hover:bg-[#242938] transition-colors"
            >
              <FileText className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Export SRT</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadProjectJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/[0.1] bg-[#1B1F2A] text-xs text-[#CBD5E1] hover:text-white hover:bg-[#242938] transition-colors"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save JSON</span>
              </button>

              <input
                ref={jsonInputRef}
                type="file"
                accept="application/json"
                onChange={handleLoadJsonFile}
                className="hidden"
                aria-label="Load saved project JSON"
              />
              <button
                type="button"
                onClick={() => jsonInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-white/[0.1] bg-[#1B1F2A] text-xs text-[#CBD5E1] hover:text-white hover:bg-[#242938] transition-colors"
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Load JSON</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
