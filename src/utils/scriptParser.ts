import { MotionPreset, SceneItem, TransitionType } from '../types/studio';

const BENGALI_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

export function normalizeDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch);
}

export interface ParsedScriptLine {
  index: number;
  text: string;
  startTime?: number;
  endTime?: number;
}

export function parseTimeToken(token: string): number | undefined {
  const clean = normalizeDigits(token.trim());
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return undefined;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 1 && /^\d+(\.\d+)?$/.test(clean)) {
    return parts[0];
  }
  return undefined;
}

/**
 * Parses numbered script lines such as:
 *   "1. রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।"
 *   "21) নতুন দৃশ্য..."
 *   "1 | 00:00 - 00:03.6 | রাত তখন..."
 *   "১. বাংলা সংখ্যা..."
 */
export function parseNumberedScript(rawText: string): ParsedScriptLine[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const results: ParsedScriptLine[] = [];
  let fallbackIndex = 1;

  for (const line of lines) {
    // Check pipe-delimited timestamp format: "1 | 00:00 - 00:03.6 | Caption"
    const pipeMatch = line.match(
      /^([0-9০-৯]+)\s*\|\s*([0-9০-৯:.]+)\s*[-–to]+\s*([0-9০-৯:.]+)\s*\|\s*(.+)$/i
    );
    if (pipeMatch) {
      const idx = parseInt(normalizeDigits(pipeMatch[1]), 10);
      const startTime = parseTimeToken(pipeMatch[2]);
      const endTime = parseTimeToken(pipeMatch[3]);
      results.push({
        index: idx,
        text: pipeMatch[4].trim(),
        startTime,
        endTime,
      });
      fallbackIndex = idx + 1;
      continue;
    }

    // Check numbered line with optional bracketed timestamp: "1. [00:00-00:03.6] Caption" or "1. Caption"
    const numMatch = line.match(/^([0-9০-৯]+)\s*[.):\-–]\s*(.+)$/);
    if (numMatch) {
      const idx = parseInt(normalizeDigits(numMatch[1]), 10);
      let rest = numMatch[2].trim();
      let startTime: number | undefined;
      let endTime: number | undefined;

      const bracketMatch = rest.match(
        /^\[([0-9০-৯:.]+)\s*[-–]\s*([0-9০-৯:.]+)\]\s*(.*)$/
      );
      if (bracketMatch) {
        startTime = parseTimeToken(bracketMatch[1]);
        endTime = parseTimeToken(bracketMatch[2]);
        rest = bracketMatch[3].trim();
      }

      results.push({
        index: idx,
        text: rest,
        startTime,
        endTime,
      });
      fallbackIndex = idx + 1;
      continue;
    }

    // Unnumbered line fallback
    results.push({
      index: fallbackIndex,
      text: line,
    });
    fallbackIndex += 1;
  }

  return results;
}

/**
 * Extracts scene number from an image filename, supporting leading zero padding,
 * prefixes, and Bengali digits:
 *   "001_e4badb14_b669f07d.jpg" -> 1
 *   "scene_042.png" -> 42
 *   "512.webp" -> 512
 */
export function extractImageNumber(filename: string): number | null {
  const base = normalizeDigits(filename.replace(/\.[^/.]+$/, '').trim());

  // Priority 1: Leading number (e.g., "001_hash", "21-river", "505")
  const leading = base.match(/^(\d{1,5})(?:[^0-9]|$)/);
  if (leading) {
    const n = parseInt(leading[1], 10);
    return n > 0 ? n : null;
  }

  // Priority 2: Common scene/image prefix (e.g., "scene_042", "img-12", "frame 7")
  const prefixed = base.match(/(?:scene|img|image|frame|shot|pic|slide)[_\-\s#]*(\d{1,5})/i);
  if (prefixed) {
    const n = parseInt(prefixed[1], 10);
    return n > 0 ? n : null;
  }

  // Priority 3: First short numeric group (1..9999)
  const anyNum = base.match(/(\d{1,4})/);
  if (anyNum) {
    const n = parseInt(anyNum[1], 10);
    return n > 0 ? n : null;
  }

  return null;
}

const MOTION_CYCLE: MotionPreset[] = [
  'zoom-in',
  'pan-right',
  'zoom-out',
  'zoom-pan-right',
  'dramatic-push',
  'pan-left',
];

const TRANSITION_CYCLE: TransitionType[] = [
  'crossfade',
  'crossfade',
  'zoom-dissolve',
  'wipe-soft',
  'dip-black',
  'slide-left',
];

export function autoDirectScenes(scenes: SceneItem[]): SceneItem[] {
  return scenes.map((scene, i) => ({
    ...scene,
    motion: MOTION_CYCLE[i % MOTION_CYCLE.length],
    motionIntensity: i % 5 === 4 ? 0.19 : 0.14,
    transition: i === 0 ? 'dip-black' : TRANSITION_CYCLE[i % TRANSITION_CYCLE.length],
    transitionDuration: i % 5 === 0 ? 0.65 : 0.5,
  }));
}

export function estimateSpeechWeight(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 10;
  // Base weight from visible characters excluding spaces
  const charCount = trimmed.replace(/\s+/g, '').length;
  // Punctuation adds natural spoken pause weight (Bengali dari '।', comma, em-dash)
  const majorPauses = (trimmed.match(/[।.!?]/g) ?? []).length;
  const minorPauses = (trimmed.match(/[,—–;:]/g) ?? []).length;
  return Math.max(6, charCount + majorPauses * 8 + minorPauses * 4);
}

/**
 * Distributes scene start/end times across [rangeStart, rangeEnd] weighted by
 * speech length & punctuation, optionally snapping boundaries to detected audio
 * silence midpoints within snapToleranceSec.
 */
export function distributeSceneTimings(
  scenes: SceneItem[],
  rangeStart: number,
  rangeEnd: number,
  audioPauseMidpoints: number[] = [],
  snapToleranceSec = 0.75
): SceneItem[] {
  if (scenes.length === 0) return [];
  const totalDuration = Math.max(scenes.length * 0.5, rangeEnd - rangeStart);
  const weights = scenes.map((s) => estimateSpeechWeight(s.text));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  let cursor = rangeStart;
  const boundaries: number[] = [rangeStart];

  for (let i = 0; i < scenes.length - 1; i++) {
    const rawDur = (weights[i] / totalWeight) * totalDuration;
    let targetEnd = cursor + rawDur;

    // Snap boundary to nearest natural silence pause if one is close enough
    if (audioPauseMidpoints.length > 0) {
      let bestPause: number | null = null;
      let bestDist = snapToleranceSec;
      for (const p of audioPauseMidpoints) {
        if (p <= cursor + 0.5 || p >= rangeEnd - 0.5) continue;
        const dist = Math.abs(p - targetEnd);
        if (dist < bestDist) {
          bestDist = dist;
          bestPause = p;
        }
      }
      if (bestPause !== null) {
        targetEnd = bestPause;
      }
    }

    const rounded = Math.round(targetEnd * 100) / 100;
    boundaries.push(rounded);
    cursor = rounded;
  }

  boundaries.push(Math.round(rangeEnd * 100) / 100);

  return scenes.map((scene, i) => ({
    ...scene,
    startTime: boundaries[i],
    endTime: Math.max(boundaries[i] + 0.3, boundaries[i + 1]),
  }));
}

/**
 * Merges parsed script lines into existing scenes by scene index, preserving
 * matched imageUrls, motions, and existing timings when present, while appending
 * new scenes seamlessly (ideal for scaling from 20 to 500+ scenes in batches).
 */
export function mergeScriptIntoScenes(
  existingScenes: SceneItem[],
  parsedLines: ParsedScriptLine[],
  defaultDurationPerNewScene = 3.0
): SceneItem[] {
  const byIndex = new Map<number, SceneItem>();
  for (const s of existingScenes) {
    byIndex.set(s.index, s);
  }

  let runningEnd =
    existingScenes.length > 0
      ? Math.max(...existingScenes.map((s) => s.endTime))
      : 0;

  for (let i = 0; i < parsedLines.length; i++) {
    const line = parsedLines[i];
    const existing = byIndex.get(line.index);
    if (existing) {
      byIndex.set(line.index, {
        ...existing,
        text: line.text,
        startTime: line.startTime ?? existing.startTime,
        endTime: line.endTime ?? existing.endTime,
      });
      if (line.endTime && line.endTime > runningEnd) {
        runningEnd = line.endTime;
      }
    } else {
      const start = line.startTime ?? Math.round(runningEnd * 100) / 100;
      const end =
        line.endTime ??
        Math.round((start + defaultDurationPerNewScene) * 100) / 100;
      runningEnd = Math.max(runningEnd, end);

      byIndex.set(line.index, {
        id: `scene-${line.index}`,
        index: line.index,
        text: line.text,
        imageUrl: null,
        imageName: null,
        startTime: start,
        endTime: end,
        motion: MOTION_CYCLE[(line.index - 1) % MOTION_CYCLE.length],
        motionIntensity: 0.14,
        transition:
          line.index === 1
            ? 'dip-black'
            : TRANSITION_CYCLE[(line.index - 1) % TRANSITION_CYCLE.length],
        transitionDuration: 0.55,
        accentGlow: false,
      });
    }
  }

  return Array.from(byIndex.values()).sort((a, b) => a.index - b.index);
}

export interface BatchMatchSummary {
  updatedScenes: SceneItem[];
  matchedCount: number;
  createdCount: number;
  unmatchedFiles: string[];
}

/**
 * Matches an uploaded batch of image files (e.g., 50 or 500 files) by filename number
 * against scenes, creating new scenes if the file number doesn't exist yet.
 */
export function matchBatchImagesToScenes(
  existingScenes: SceneItem[],
  uploads: Array<{ name: string; url: string }>,
  mode: 'by-number' | 'append-sequential' = 'by-number'
): BatchMatchSummary {
  const byIndex = new Map<number, SceneItem>();
  for (const s of existingScenes) {
    byIndex.set(s.index, { ...s });
  }

  let matchedCount = 0;
  let createdCount = 0;
  const unmatchedFiles: string[] = [];

  let maxIndex = existingScenes.reduce((m, s) => Math.max(m, s.index), 0);
  let maxEnd = existingScenes.reduce((m, s) => Math.max(m, s.endTime), 0);

  // Sort uploads naturally by extracted number first so sequential operations stay ordered
  const sortedUploads = [...uploads].sort((a, b) => {
    const na = extractImageNumber(a.name) ?? Number.MAX_SAFE_INTEGER;
    const nb = extractImageNumber(b.name) ?? Number.MAX_SAFE_INTEGER;
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name);
  });

  for (const file of sortedUploads) {
    let targetIndex: number | null = null;
    if (mode === 'by-number') {
      targetIndex = extractImageNumber(file.name);
      if (targetIndex === null) {
        unmatchedFiles.push(file.name);
        continue;
      }
    } else {
      maxIndex += 1;
      targetIndex = maxIndex;
    }

    const existing = byIndex.get(targetIndex);
    if (existing) {
      byIndex.set(targetIndex, {
        ...existing,
        imageUrl: file.url,
        imageName: file.name,
      });
      matchedCount += 1;
    } else {
      const start = Math.round(maxEnd * 100) / 100;
      const end = Math.round((start + 3.0) * 100) / 100;
      maxEnd = end;
      maxIndex = Math.max(maxIndex, targetIndex);
      byIndex.set(targetIndex, {
        id: `scene-${targetIndex}`,
        index: targetIndex,
        text: '',
        imageUrl: file.url,
        imageName: file.name,
        startTime: start,
        endTime: end,
        motion: MOTION_CYCLE[(targetIndex - 1) % MOTION_CYCLE.length],
        motionIntensity: 0.14,
        transition: TRANSITION_CYCLE[(targetIndex - 1) % TRANSITION_CYCLE.length],
        transitionDuration: 0.55,
        accentGlow: false,
      });
      createdCount += 1;
      matchedCount += 1;
    }
  }

  return {
    updatedScenes: Array.from(byIndex.values()).sort((a, b) => a.index - b.index),
    matchedCount,
    createdCount,
    unmatchedFiles,
  };
}

function formatSrtTimestamp(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, ms)).padStart(3, '0');
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

export function generateSrtContent(scenes: SceneItem[]): string {
  const blocks: string[] = [];
  let seq = 1;
  for (const scene of scenes) {
    if (!scene.text.trim()) continue;
    blocks.push(
      `${seq}\n${formatSrtTimestamp(scene.startTime)} --> ${formatSrtTimestamp(
        scene.endTime
      )}\n${scene.text.trim()}`
    );
    seq += 1;
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}
