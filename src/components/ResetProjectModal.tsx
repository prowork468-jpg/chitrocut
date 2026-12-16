import React, { useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';

interface ResetProjectModalProps {
  isOpen: boolean;
  sceneCount: number;
  imageCount: number;
  voicePartCount: number;
  onCancel: () => void;
  onConfirmReset: (nextTitle: string) => void;
}

export function ResetProjectModal({
  isOpen,
  sceneCount,
  imageCount,
  voicePartCount,
  onCancel,
  onConfirmReset,
}: ResetProjectModalProps) {
  const [nextTitle, setNextTitle] = useState('');

  useEffect(() => {
    if (isOpen) {
      setNextTitle('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const hasContent = sceneCount > 0 || imageCount > 0 || voicePartCount > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirmReset(nextTitle.trim());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-project-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-white/[0.12] bg-[#14171F] shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <RotateCcw className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
            <h2 id="reset-project-title" className="text-base font-semibold text-[#F8FAFC]">
              Start New Video Project
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close new project modal"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-[#94A3B8] hover:text-white hover:bg-white/[0.06]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-xs text-[#CBD5E1] leading-relaxed">
            {hasContent ? (
              <>
                This will remove all current scenes (
                <span className="font-mono text-[#F8FAFC]">{sceneCount}</span>), images (
                <span className="font-mono text-[#F8FAFC]">{imageCount}</span>), voiceover parts (
                <span className="font-mono text-[#F8FAFC]">{voicePartCount}</span>), and script
                text so you can start a fresh video on any new topic with full memory freed.
              </>
            ) : (
              'Your workspace is already empty. Enter a title below to begin your next video project.'
            )}
          </p>

          <div>
            <label
              htmlFor="next-project-title-input"
              className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
            >
              New Video Title (Optional)
            </label>
            <input
              id="next-project-title-input"
              type="text"
              value={nextTitle}
              onChange={(e) => setNextTitle(e.target.value)}
              placeholder="e.g., Documentary Episode 2..."
              className="w-full rounded-md border border-white/[0.1] bg-[#1B1F2A] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-amber-500/70"
            />
          </div>

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md border border-white/[0.12] bg-[#181C26] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-[#222736] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-amber-400 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear All & Start Fresh</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
