import { Download, RotateCcw } from 'lucide-react';
import { WorkspaceTab } from '../types/studio';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onRequestReset: () => void;
  onOpenExport: () => void;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'scenes', label: 'Scenes' },
  { id: 'voice', label: 'Voiceover' },
  { id: 'import', label: 'Batch Import' },
  { id: 'script', label: 'Script & Sync' },
  { id: 'look', label: 'Look & Captions' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onRequestReset,
  onOpenExport,
}: TopBarProps) {
  return (
    <header className="h-14 shrink-0 border-b border-white/[0.08] bg-[#11141B] px-4 md:px-6 flex items-center justify-between gap-3 md:gap-8">
      {/* Zone 1: Single-line Brand Wordmark */}
      <span className="text-base font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap shrink-0">
        ChitraCut Studio
      </span>

      {/* Zone 2: Clean Single-Line Navigation Links (Desktop) */}
      <nav
        aria-label="Workspace sections"
        className="hidden md:flex items-center gap-6 xl:gap-7"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 rounded-sm ${
                isActive
                  ? 'text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#E2E8F0]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Reset & Export Actions */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onRequestReset}
          aria-label="New Project"
          title="Clear all scenes, images, voiceover, and script to start a new video"
          className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#181C26] px-2.5 md:px-3 py-2 text-xs font-medium text-[#CBD5E1] hover:text-white hover:bg-[#222736] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
        >
          <RotateCcw className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          <span className="hidden sm:inline">New Project</span>
          <span className="sm:hidden">New</span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 md:gap-2 rounded-md bg-amber-500 px-3 md:px-4 py-2 text-xs font-semibold text-[#0B0D12] hover:bg-amber-400 active:bg-amber-600 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Export Video</span>
        </button>
      </div>
    </header>
  );
}
