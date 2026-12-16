export type MotionPreset =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'zoom-pan-right'
  | 'dramatic-push'
  | 'static';

export type TransitionType =
  | 'crossfade'
  | 'dip-black'
  | 'slide-left'
  | 'zoom-dissolve'
  | 'wipe-soft'
  | 'cut';

export type ColorGrade =
  | 'original'
  | 'warm-historical'
  | 'moonlit-noir'
  | 'sepia-archive';

export type CaptionStylePreset =
  | 'cinematic'
  | 'editorial-bar'
  | 'bold-box'
  | 'minimal-shadow';

export type CaptionPosition = 'bottom' | 'center' | 'top';

export type AspectRatio = '16:9' | '9:16' | '1:1';

export type WorkspaceTab = 'scenes' | 'voice' | 'import' | 'script' | 'look';

export interface SpeechInterval {
  start: number;
  end: number;
}

export interface VoicePart {
  id: string;
  name: string;
  url: string;
  duration: number;
  startOffset: number;
  endOffset: number;
  peaks: number[];
  pauseMidpoints: number[];
  speechIntervals?: SpeechInterval[];
  startSceneIndex?: number;
  endSceneIndex?: number;
  status: 'loading' | 'ready' | 'error';
}

export interface SceneItem {
  id: string;
  index: number;
  text: string;
  imageUrl: string | null;
  imageName: string | null;
  startTime: number;
  endTime: number;
  motion: MotionPreset;
  motionIntensity: number; // 0.05 to 0.28
  transition: TransitionType;
  transitionDuration: number; // seconds, 0.2 to 1.2
  accentGlow?: boolean; // Optional warm torch/lamp flicker boost for this scene
}

export interface AtmosphereSettings {
  vignette: number; // 0 to 1
  filmGrain: number; // 0 to 0.5
  lampGlow: boolean;
  dustMotes: boolean;
  embers: boolean;
  letterbox: boolean;
  colorGrade: ColorGrade;
}

export interface CaptionSettings {
  enabled: boolean;
  preset: CaptionStylePreset;
  position: CaptionPosition;
  fontSize: number; // 24 to 56 (base 1080p scale)
  fontFamily: 'serif' | 'sans';
  wordHighlight: boolean;
  showSceneNumber: boolean;
}

export interface StudioProject {
  title: string;
  aspectRatio: AspectRatio;
  audioUrl: string | null;
  audioName: string;
  audioDuration: number;
  voiceParts: VoicePart[];
  voiceGapSec: number;
  scenes: SceneItem[];
  atmosphere: AtmosphereSettings;
  captions: CaptionSettings;
}

export interface ExportOptions {
  resolution: '720p' | '1080p';
  fps: 24 | 30;
  rangeMode: 'mapped' | 'full';
}
