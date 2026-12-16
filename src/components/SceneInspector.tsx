import React, { useRef } from 'react';
import { ImagePlus, Trash2, CopyCheck, Flame } from 'lucide-react';
import { MotionPreset, SceneItem, TransitionType } from '../types/studio';

interface SceneInspectorProps {
  scene: SceneItem | null;
  totalScenes: number;
  onUpdateScene: (sceneId: string, patch: Partial<SceneItem>) => void;
  onDeleteScene: (sceneId: string) => void;
  onApplyStyleToAll: (scene: SceneItem) => void;
}

const MOTION_OPTIONS: Array<{ value: MotionPreset; label: string }> = [
  { value: 'zoom-in', label: 'Slow Zoom In' },
  { value: 'zoom-out', label: 'Slow Zoom Out' },
  { value: 'pan-right', label: 'Pan Right' },
  { value: 'pan-left', label: 'Pan Left' },
  { value: 'zoom-pan-right', label: 'Zoom + Pan Right' },
  { value: 'dramatic-push', label: 'Dramatic Push-In' },
  { value: 'static', label: 'Static Frame' },
];

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'crossfade', label: 'Crossfade' },
  { value: 'dip-black', label: 'Dip to Black' },
  { value: 'zoom-dissolve', label: 'Zoom Dissolve' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'wipe-soft', label: 'Soft Wipe' },
  { value: 'cut', label: 'Hard Cut' },
];

export function SceneInspector({
  scene,
  totalScenes,
  onUpdateScene,
  onDeleteScene,
  onApplyStyleToAll,
}: SceneInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!scene) {
    return (
      <aside
        aria-label="Scene inspector"
        className="order-3 w-full lg:w-72 xl:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#11141B] p-5 flex flex-col justify-center items-center text-center text-xs text-[#94A3B8] leading-relaxed"
      >
        <p>
          Add scenes from a script or image batch, then select any scene to customize its timing,
          zoom motion, transition, and caption.
        </p>
      </aside>
    );
  }

  const duration = Math.max(0, scene.endTime - scene.startTime);

  const handleReplaceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    onUpdateScene(scene.id, { imageUrl: url, imageName: file.name });
    e.target.value = '';
  };

  return (
    <aside
      aria-label="Scene inspector"
      className="order-3 w-full lg:w-72 xl:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-white/[0.08] bg-[#11141B] flex flex-col overflow-hidden"
    >
      {/* Inspector Header */}
      <div className="h-11 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <h2 className="font-semibold text-[#F8FAFC] font-mono tabular-nums">
            Scene #{String(scene.index).padStart(3, '0')}
          </h2>
          <span aria-hidden="true" className="text-[#64748B]">·</span>
          <span className="font-mono tabular-nums text-[#94A3B8]">
            {duration.toFixed(1)}s
          </span>
        </div>

        <button
          type="button"
          onClick={() => onDeleteScene(scene.id)}
          disabled={totalScenes === 0}
          aria-label={`Delete Scene #${scene.index}`}
          className="h-7 w-7 inline-flex items-center justify-center rounded text-[#94A3B8] hover:text-red-400 hover:bg-red-500/10 disabled:opacity-40 transition-colors"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Inspector Controls */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Artwork Preview + Swap */}
        <div className="space-y-2">
          <div className="aspect-video w-full rounded-md overflow-hidden border border-white/[0.08] bg-[#161922] relative flex items-center justify-center">
            {scene.imageUrl ? (
              <img
                src={scene.imageUrl}
                alt={`Scene ${scene.index} illustration`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs text-[#94A3B8]">No image assigned</span>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#94A3B8] truncate font-mono">
              {scene.imageName ?? 'Unassigned'}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleReplaceImage}
              className="hidden"
              aria-label={`Upload image for Scene ${scene.index}`}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/[0.1] bg-[#181C26] text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors whitespace-nowrap shrink-0"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{scene.imageUrl ? 'Replace' : 'Add Image'}</span>
            </button>
          </div>
        </div>

        {/* Caption Text */}
        <div className="space-y-1.5">
          <label
            htmlFor="inspector-caption"
            className="block text-xs font-medium text-[#CBD5E1]"
          >
            Caption Text
          </label>
          <textarea
            id="inspector-caption"
            rows={3}
            value={scene.text}
            onChange={(e) => onUpdateScene(scene.id, { text: e.target.value })}
            placeholder="Enter scene caption..."
            className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-3 py-2 text-sm text-[#F8FAFC] leading-relaxed focus:outline-none focus:border-amber-500/70 resize-none"
          />
        </div>

        {/* Timing In / Out */}
        <div className="space-y-2 pt-3 border-t border-white/[0.06]">
          <span className="block text-xs font-medium text-[#CBD5E1]">
            Timing (seconds)
          </span>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inspector-start"
                className="block text-xs text-[#94A3B8] mb-1"
              >
                Start
              </label>
              <input
                id="inspector-start"
                type="number"
                min={0}
                step={0.1}
                value={Number(scene.startTime.toFixed(2))}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  onUpdateScene(scene.id, {
                    startTime: val,
                    endTime: Math.max(val + 0.3, scene.endTime),
                  });
                }}
                className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F8FAFC] focus:outline-none focus:border-amber-500/70"
              />
            </div>
            <div>
              <label
                htmlFor="inspector-end"
                className="block text-xs text-[#94A3B8] mb-1"
              >
                End
              </label>
              <input
                id="inspector-end"
                type="number"
                min={scene.startTime + 0.3}
                step={0.1}
                value={Number(scene.endTime.toFixed(2))}
                onChange={(e) => {
                  const val = Math.max(scene.startTime + 0.3, Number(e.target.value) || 0.3);
                  onUpdateScene(scene.id, { endTime: val });
                }}
                className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#F8FAFC] focus:outline-none focus:border-amber-500/70"
              />
            </div>
          </div>
        </div>

        {/* Camera Motion (Ken Burns) */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          <div>
            <label
              htmlFor="inspector-motion"
              className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
            >
              Camera Motion
            </label>
            <select
              id="inspector-motion"
              value={scene.motion}
              onChange={(e) =>
                onUpdateScene(scene.id, { motion: e.target.value as MotionPreset })
              }
              className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-amber-500/70"
            >
              {MOTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="inspector-motion-strength" className="text-[#94A3B8]">
                Motion Strength
              </label>
              <span className="font-mono tabular-nums text-[#E2E8F0]">
                {Math.round(scene.motionIntensity * 100)}%
              </span>
            </div>
            <input
              id="inspector-motion-strength"
              type="range"
              min={0.05}
              max={0.26}
              step={0.01}
              value={scene.motionIntensity}
              onChange={(e) =>
                onUpdateScene(scene.id, { motionIntensity: Number(e.target.value) })
              }
              className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
            />
          </div>
        </div>

        {/* Entrance Transition */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          <div>
            <label
              htmlFor="inspector-transition"
              className="block text-xs font-medium text-[#CBD5E1] mb-1.5"
            >
              Entrance Transition
            </label>
            <select
              id="inspector-transition"
              value={scene.transition}
              onChange={(e) =>
                onUpdateScene(scene.id, {
                  transition: e.target.value as TransitionType,
                })
              }
              className="w-full rounded-md border border-white/[0.1] bg-[#161922] px-2.5 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:border-amber-500/70"
            >
              {TRANSITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="inspector-trans-dur" className="text-[#94A3B8]">
                Transition Duration
              </label>
              <span className="font-mono tabular-nums text-[#E2E8F0]">
                {scene.transitionDuration.toFixed(2)}s
              </span>
            </div>
            <input
              id="inspector-trans-dur"
              type="range"
              min={0.2}
              max={1.2}
              step={0.05}
              value={scene.transitionDuration}
              onChange={(e) =>
                onUpdateScene(scene.id, { transitionDuration: Number(e.target.value) })
              }
              className="w-full h-1.5 accent-amber-500 bg-[#252A38] rounded-lg cursor-pointer"
            />
          </div>

          <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
            <span className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1]">
              <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Warm Torchlight Boost</span>
            </span>
            <input
              type="checkbox"
              checked={Boolean(scene.accentGlow)}
              onChange={(e) =>
                onUpdateScene(scene.id, { accentGlow: e.target.checked })
              }
              className="h-4 w-4 accent-amber-500 rounded cursor-pointer"
            />
          </label>
        </div>

        {/* Apply to All */}
        <div className="pt-3 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => onApplyStyleToAll(scene)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-white/[0.1] bg-[#181C26] px-3 py-2 text-xs font-medium text-[#E2E8F0] hover:bg-[#222736] transition-colors whitespace-nowrap"
          >
            <CopyCheck className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Apply Motion & Transition to All</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
