import { AspectRatio, MotionPreset, SceneItem } from '../types/studio';

export interface ActiveSceneFrame {
  current: SceneItem | null;
  previous: SceneItem | null;
  sceneProgress: number; // 0..1 within current scene
  transitionProgress: number; // 0..1 during entrance transition (1 when finished)
  inTransition: boolean;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutQuart(t: number): number {
  const x = clamp(t, 0, 1);
  return 1 - Math.pow(1 - x, 4);
}

/**
 * Finds the active scene and transition state at a given playback timestamp.
 */
export function resolveActiveScene(
  scenes: SceneItem[],
  timeSec: number
): ActiveSceneFrame {
  if (scenes.length === 0) {
    return {
      current: null,
      previous: null,
      sceneProgress: 0,
      transitionProgress: 1,
      inTransition: false,
    };
  }

  let activeIdx = -1;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i];
    if (timeSec >= s.startTime && timeSec < s.endTime) {
      activeIdx = i;
      break;
    }
  }

  // Handle boundary at or after last scene, or before first scene
  if (activeIdx === -1) {
    if (timeSec < scenes[0].startTime) {
      activeIdx = 0;
    } else if (timeSec >= scenes[scenes.length - 1].endTime) {
      activeIdx = scenes.length - 1;
    } else {
      // Gap between scenes: hold the most recent scene that started before timeSec
      for (let i = scenes.length - 1; i >= 0; i--) {
        if (timeSec >= scenes[i].startTime) {
          activeIdx = i;
          break;
        }
      }
      if (activeIdx === -1) activeIdx = 0;
    }
  }

  const current = scenes[activeIdx];
  const previous = activeIdx > 0 ? scenes[activeIdx - 1] : null;
  const duration = Math.max(0.1, current.endTime - current.startTime);
  const elapsed = clamp(timeSec - current.startTime, 0, duration);
  const sceneProgress = clamp(elapsed / duration, 0, 1);

  const effectiveTransDur =
    !previous || current.transition === 'cut'
      ? 0
      : Math.min(current.transitionDuration, duration * 0.55);

  const inTransition = effectiveTransDur > 0 && elapsed < effectiveTransDur;
  const transitionProgress = inTransition
    ? clamp(elapsed / effectiveTransDur, 0, 1)
    : 1;

  return {
    current,
    previous,
    sceneProgress,
    transitionProgress,
    inTransition,
  };
}

export interface KenBurnsTransform {
  scale: number;
  offsetX: number; // normalized fraction of canvas width (-0.08..+0.08)
  offsetY: number; // normalized fraction of canvas height (-0.06..+0.06)
}

/**
 * Computes smooth Ken Burns camera scale and translation that always over-scans
 * slightly so edges never reveal empty canvas margins.
 */
export function computeKenBurnsTransform(
  motion: MotionPreset,
  intensity: number,
  progress: number
): KenBurnsTransform {
  const p = clamp(progress, 0, 1);
  const amount = clamp(intensity, 0.04, 0.28);

  switch (motion) {
    case 'zoom-in':
      return {
        scale: 1.03 + amount * p,
        offsetX: 0,
        offsetY: 0,
      };
    case 'zoom-out':
      return {
        scale: 1.03 + amount * (1 - p),
        offsetX: 0,
        offsetY: 0,
      };
    case 'pan-right': {
      const overscan = 1.08 + amount * 0.5;
      const shift = amount * 0.34;
      return {
        scale: overscan,
        offsetX: -shift + shift * 2 * p,
        offsetY: 0,
      };
    }
    case 'pan-left': {
      const overscan = 1.08 + amount * 0.5;
      const shift = amount * 0.34;
      return {
        scale: overscan,
        offsetX: shift - shift * 2 * p,
        offsetY: 0,
      };
    }
    case 'zoom-pan-right': {
      const shift = amount * 0.25;
      return {
        scale: 1.06 + amount * 0.85 * p,
        offsetX: -shift + shift * 2 * p,
        offsetY: -amount * 0.08 * p,
      };
    }
    case 'dramatic-push': {
      const eased = easeOutQuart(p);
      return {
        scale: 1.02 + amount * 1.15 * eased,
        offsetX: 0,
        offsetY: -amount * 0.06 * eased,
      };
    }
    case 'static':
    default:
      return { scale: 1.01, offsetX: 0, offsetY: 0 };
  }
}

export function getMappedDuration(scenes: SceneItem[]): number {
  if (scenes.length === 0) return 0;
  return Math.max(...scenes.map((s) => s.endTime));
}

export function formatTimecode(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getCanvasDimensions(
  aspectRatio: AspectRatio,
  resolution: '720p' | '1080p' = '720p'
): { width: number; height: number } {
  const is1080 = resolution === '1080p';
  switch (aspectRatio) {
    case '9:16':
      return is1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '1:1':
      return is1080 ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
    case '16:9':
    default:
      return is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  }
}
