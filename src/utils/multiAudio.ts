import { SpeechInterval, VoicePart } from '../types/studio';
import { extractImageNumber } from './scriptParser';

export interface VoiceTimelineSummary {
  parts: VoicePart[];
  totalDuration: number;
  combinedPauses: number[];
  combinedSpeechIntervals: SpeechInterval[];
}

/**
 * Computes sequential startOffset / endOffset for each voice part with optional gapSec
 * between parts, plus total combined duration, global pause midpoints, and global speech intervals.
 */
export function computeVoiceTimeline(
  rawParts: VoicePart[],
  gapSec = 0
): VoiceTimelineSummary {
  const safeGap = Math.max(0, Math.min(5, gapSec));
  let cursor = 0;
  const parts: VoicePart[] = [];
  const combinedPauses: number[] = [];
  const combinedSpeechIntervals: SpeechInterval[] = [];

  for (let i = 0; i < rawParts.length; i++) {
    const p = rawParts[i];
    const dur = Math.max(0, p.duration);
    const startOffset = Math.round(cursor * 1000) / 1000;
    const endOffset = Math.round((startOffset + dur) * 1000) / 1000;

    parts.push({
      ...p,
      startOffset,
      endOffset,
    });

    for (const localPause of p.pauseMidpoints) {
      if (localPause >= 0 && localPause <= dur) {
        combinedPauses.push(Math.round((startOffset + localPause) * 100) / 100);
      }
    }

    if (p.speechIntervals && p.speechIntervals.length > 0) {
      for (const seg of p.speechIntervals) {
        const s = Math.max(0, Math.min(dur, seg.start));
        const e = Math.max(s, Math.min(dur, seg.end));
        if (e - s >= 0.05) {
          combinedSpeechIntervals.push({
            start: Math.round((startOffset + s) * 100) / 100,
            end: Math.round((startOffset + e) * 100) / 100,
          });
        }
      }
    } else if (dur > 0) {
      combinedSpeechIntervals.push({ start: startOffset, end: endOffset });
    }

    cursor = endOffset;
    if (i < rawParts.length - 1) {
      // Natural boundary between two voice chunks is also a great sync pause point
      combinedPauses.push(Math.round((endOffset + safeGap / 2) * 100) / 100);
      cursor += safeGap;
    }
  }

  return {
    parts,
    totalDuration: Math.round(cursor * 1000) / 1000,
    combinedPauses: combinedPauses.sort((a, b) => a - b),
    combinedSpeechIntervals,
  };
}

export interface ActiveVoiceSegment {
  part: VoicePart | null;
  partIndex: number;
  localTime: number;
  inGap: boolean;
}

/**
 * Resolves which voiceover part should be playing at a global timeline timestamp.
 */
export function resolveVoicePartAtTime(
  parts: VoicePart[],
  globalTimeSec: number
): ActiveVoiceSegment {
  if (parts.length === 0) {
    return { part: null, partIndex: -1, localTime: 0, inGap: false };
  }

  const t = Math.max(0, globalTimeSec);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (t >= p.startOffset && t < p.endOffset) {
      return {
        part: p,
        partIndex: i,
        localTime: Math.max(0, t - p.startOffset),
        inGap: false,
      };
    }
    // Check if t lies inside the inter-part gap right after part i
    if (i < parts.length - 1 && t >= p.endOffset && t < parts[i + 1].startOffset) {
      return {
        part: null,
        partIndex: i,
        localTime: 0,
        inGap: true,
      };
    }
  }

  return { part: null, partIndex: -1, localTime: 0, inGap: false };
}

/**
 * Naturally sorts uploaded voice files like "1.wav", "2.wav", "part_3.mp3", "৪.m4a", "5.wav".
 */
export function sortVoiceFiles<T extends { name: string }>(files: T[]): T[] {
  return [...files].sort((a, b) => {
    const na = extractImageNumber(a.name);
    const nb = extractImageNumber(b.name);
    if (na !== null && nb !== null && na !== nb) {
      return na - nb;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  });
}

/**
 * Builds a unified array of waveform peaks across all voice parts proportional to each
 * part's duration on the master timeline.
 */
export function buildMasterWaveformPeaks(
  parts: VoicePart[],
  totalDuration: number,
  targetBars = 520
): number[] {
  if (parts.length === 0 || totalDuration <= 0 || targetBars <= 0) return [];
  const bars = new Array<number>(targetBars).fill(0);

  for (let b = 0; b < targetBars; b++) {
    const t = ((b + 0.5) / targetBars) * totalDuration;
    const resolved = resolveVoicePartAtTime(parts, t);
    if (!resolved.part || resolved.part.peaks.length === 0 || resolved.part.duration <= 0) {
      bars[b] = 0;
      continue;
    }
    const norm = Math.min(
      0.9999,
      Math.max(0, resolved.localTime / resolved.part.duration)
    );
    const peakIdx = Math.floor(norm * resolved.part.peaks.length);
    bars[b] = resolved.part.peaks[peakIdx] ?? 0;
  }

  return bars;
}

/**
 * Moves an item in an array from `fromIndex` to `toIndex`.
 */
export function reorderVoiceParts(
  parts: VoicePart[],
  fromIndex: number,
  toIndex: number
): VoicePart[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= parts.length ||
    toIndex >= parts.length ||
    fromIndex === toIndex
  ) {
    return parts;
  }
  const copy = [...parts];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}
