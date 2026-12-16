import { SceneItem, SpeechInterval, VoicePart } from '../types/studio';
import { estimateSpeechWeight } from './scriptParser';

export interface AlignedAnchor {
  sceneIndex: number;
  startSec: number;
  endSec: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Clips speech intervals strictly to [rangeStart, rangeEnd] and merges overlaps.
 */
export function clipSpeechIntervals(
  intervals: SpeechInterval[],
  rangeStart: number,
  rangeEnd: number
): SpeechInterval[] {
  const clipped: SpeechInterval[] = [];
  for (const seg of intervals) {
    const s = Math.max(rangeStart, seg.start);
    const e = Math.min(rangeEnd, seg.end);
    if (e - s >= 0.04) {
      clipped.push({ start: s, end: e });
    }
  }
  clipped.sort((a, b) => a.start - b.start);
  const merged: SpeechInterval[] = [];
  for (const seg of clipped) {
    const prev = merged[merged.length - 1];
    if (prev && seg.start <= prev.end + 0.02) {
      prev.end = Math.max(prev.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Maps a cumulative active-speech-time position `speechPos` onto wall-clock audio time
 * inside `intervals`, skipping silence gaps cleanly so long dramatic pauses never cause drift.
 */
function mapSpeechPosToTime(intervals: SpeechInterval[], speechPos: number): number {
  if (intervals.length === 0) return 0;
  let remaining = Math.max(0, speechPos);
  for (let i = 0; i < intervals.length; i++) {
    const seg = intervals[i];
    const len = seg.end - seg.start;
    if (remaining <= len + 1e-6) {
      return seg.start + remaining;
    }
    remaining -= len;
  }
  return intervals[intervals.length - 1].end;
}

/**
 * Distributes scene start/end times across [rangeStart, rangeEnd] using active speech intervals
 * (skipping silence/breaths/music pauses!) and gently snapping boundaries to natural pause midpoints
 * without cumulative drift.
 */
export function distributeBySpeechActivity(
  scenes: SceneItem[],
  rangeStart: number,
  rangeEnd: number,
  speechIntervals: SpeechInterval[] = [],
  audioPauseMidpoints: number[] = [],
  snapToleranceSec = 0.6
): SceneItem[] {
  if (scenes.length === 0) return [];
  const safeEnd = Math.max(rangeStart + scenes.length * 0.25, rangeEnd);
  if (scenes.length === 1) {
    return [
      {
        ...scenes[0],
        startTime: round2(rangeStart),
        endTime: round2(safeEnd),
      },
    ];
  }

  const clipped = clipSpeechIntervals(speechIntervals, rangeStart, safeEnd);
  const activeIntervals =
    clipped.length > 0 ? clipped : [{ start: rangeStart, end: safeEnd }];
  const totalActiveSpeech = activeIntervals.reduce((acc, s) => acc + (s.end - s.start), 0);

  const weights = scenes.map((s) => estimateSpeechWeight(s.text));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const boundaries: number[] = [round2(rangeStart)];
  let cumWeight = 0;

  for (let i = 0; i < scenes.length - 1; i++) {
    cumWeight += weights[i];
    const targetSpeechPos = (cumWeight / totalWeight) * totalActiveSpeech;
    let targetTime = mapSpeechPosToTime(activeIntervals, targetSpeechPos);

    // If targetTime falls right at the end of a speech segment before a silence gap,
    // place the cut right in the midpoint of that silence gap!
    for (let k = 0; k < activeIntervals.length - 1; k++) {
      const gapStart = activeIntervals[k].end;
      const gapEnd = activeIntervals[k + 1].start;
      if (Math.abs(targetTime - gapStart) < 0.15 || Math.abs(targetTime - gapEnd) < 0.15) {
        targetTime = (gapStart + gapEnd) / 2;
        break;
      }
    }

    // Gently snap to nearest detected silence pause within snapToleranceSec
    if (audioPauseMidpoints.length > 0) {
      const prevBound = boundaries[boundaries.length - 1];
      let bestPause: number | null = null;
      let bestDist = snapToleranceSec;
      for (const p of audioPauseMidpoints) {
        if (p <= prevBound + 0.35 || p >= safeEnd - 0.35) continue;
        const dist = Math.abs(p - targetTime);
        if (dist < bestDist) {
          bestDist = dist;
          bestPause = p;
        }
      }
      if (bestPause !== null) {
        targetTime = bestPause;
      }
    }

    const prevBound = boundaries[boundaries.length - 1];
    const minNext = prevBound + 0.25;
    const maxNext = safeEnd - (scenes.length - 1 - i) * 0.25;
    const clamped = Math.max(minNext, Math.min(maxNext, targetTime));
    boundaries.push(round2(clamped));
  }

  boundaries.push(round2(safeEnd));

  return scenes.map((scene, i) => ({
    ...scene,
    startTime: boundaries[i],
    endTime: Math.max(round2(boundaries[i] + 0.25), boundaries[i + 1]),
  }));
}

/**
 * Filters a list of raw AI-detected scene anchors to keep the longest strictly
 * monotonic sequence (both sceneIndex and startSec strictly increasing), preventing
 * any single bad/hallucinated timestamp from corrupting a 570-scene timeline.
 */
export function filterMonotonicAnchors(
  rawAnchors: AlignedAnchor[],
  validSceneIndices: Set<number>,
  totalDuration: number
): AlignedAnchor[] {
  // Deduplicate by sceneIndex (keep earliest valid occurrence) and filter bounds
  const byIndex = new Map<number, AlignedAnchor>();
  for (const a of rawAnchors) {
    if (!validSceneIndices.has(a.sceneIndex)) continue;
    if (!Number.isFinite(a.startSec) || !Number.isFinite(a.endSec)) continue;
    const startSec = Math.max(0, Math.min(totalDuration - 0.1, a.startSec));
    const endSec = Math.max(startSec + 0.2, Math.min(totalDuration, a.endSec));
    if (!byIndex.has(a.sceneIndex)) {
      byIndex.set(a.sceneIndex, {
        sceneIndex: a.sceneIndex,
        startSec: round2(startSec),
        endSec: round2(endSec),
      });
    }
  }

  const sorted = Array.from(byIndex.values()).sort((a, b) => a.sceneIndex - b.sceneIndex);
  if (sorted.length <= 1) return sorted;

  // Longest Strictly Increasing Subsequence by startSec
  const n = sorted.length;
  const dp = new Array<number>(n).fill(1);
  const parent = new Array<number>(n).fill(-1);
  let bestLen = 1;
  let bestEnd = 0;

  for (let i = 1; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (sorted[j].startSec + 0.15 < sorted[i].startSec && dp[j] + 1 > dp[i]) {
        dp[i] = dp[j] + 1;
        parent[i] = j;
      }
    }
    if (dp[i] > bestLen) {
      bestLen = dp[i];
      bestEnd = i;
    }
  }

  const result: AlignedAnchor[] = [];
  let cur = bestEnd;
  while (cur !== -1) {
    result.push(sorted[cur]);
    cur = parent[cur];
  }
  result.reverse();

  // Ensure each anchor's endSec never exceeds the next anchor's startSec
  for (let i = 0; i < result.length - 1; i++) {
    if (result[i].endSec > result[i + 1].startSec) {
      result[i].endSec = round2(
        Math.max(result[i].startSec + 0.2, result[i + 1].startSec)
      );
    }
  }
  return result;
}

/**
 * Applies forced-alignment anchors across a full timeline (e.g. 570 scenes & 5 audio parts).
 * Anchored scenes receive exact spoken timestamps; any gaps or un-anchored scenes between
 * consecutive anchors are interpolated strictly inside [prevAnchorEnd, nextAnchorStart]
 * using active speech intervals so there is zero cumulative drift anywhere in the video.
 */
export function applyAlignedAnchors(
  scenes: SceneItem[],
  rawAnchors: AlignedAnchor[],
  totalDuration: number,
  speechIntervals: SpeechInterval[] = [],
  pauseMidpoints: number[] = []
): { scenes: SceneItem[]; anchoredCount: number } {
  if (scenes.length === 0) return { scenes: [], anchoredCount: 0 };
  const safeTotal = Math.max(totalDuration, scenes.length * 0.25);

  const validIndices = new Set(scenes.map((s) => s.index));
  const anchors = filterMonotonicAnchors(rawAnchors, validIndices, safeTotal);

  if (anchors.length === 0) {
    return {
      scenes: distributeBySpeechActivity(
        scenes,
        0,
        safeTotal,
        speechIntervals,
        pauseMidpoints
      ),
      anchoredCount: 0,
    };
  }

  const posByIndex = new Map<number, number>();
  scenes.forEach((s, i) => posByIndex.set(s.index, i));

  const anchoredPositions = anchors
    .map((a) => ({ pos: posByIndex.get(a.sceneIndex)!, anchor: a }))
    .filter((item) => item.pos !== undefined)
    .sort((a, b) => a.pos - b.pos);

  const output: SceneItem[] = scenes.map((s) => ({ ...s }));

  // 1. Apply exact anchor timestamps first
  for (const { pos, anchor } of anchoredPositions) {
    output[pos].startTime = anchor.startSec;
    output[pos].endTime = anchor.endSec;
  }

  // 2. Fill leading un-anchored scenes before first anchor
  const first = anchoredPositions[0];
  if (first.pos > 0) {
    const leadingSlice = output.slice(0, first.pos);
    const syncedLeading = distributeBySpeechActivity(
      leadingSlice,
      0,
      Math.max(first.pos * 0.25, first.anchor.startSec),
      speechIntervals,
      pauseMidpoints,
      0.4
    );
    for (let i = 0; i < syncedLeading.length; i++) {
      output[i] = syncedLeading[i];
    }
  } else {
    // First scene starts cleanly at 0.0 so frame 0 isn't blank
    output[0].startTime = 0;
  }

  // 3. Fill spans between consecutive anchors seamlessly
  for (let k = 0; k < anchoredPositions.length - 1; k++) {
    const left = anchoredPositions[k];
    const right = anchoredPositions[k + 1];
    const gapCount = right.pos - left.pos - 1;

    if (gapCount === 0) {
      // Adjacent anchored scenes: close small pause gaps cleanly at midpoint
      const midGap = right.anchor.startSec - left.anchor.endSec;
      if (midGap > 0.01) {
        const splitPoint = round2(left.anchor.endSec + midGap * 0.5);
        output[left.pos].endTime = splitPoint;
        output[right.pos].startTime = splitPoint;
      } else {
        output[left.pos].endTime = right.anchor.startSec;
      }
    } else {
      const spanStart = output[left.pos].endTime;
      const spanEnd = Math.max(spanStart + gapCount * 0.25, right.anchor.startSec);
      const middleSlice = output.slice(left.pos + 1, right.pos);
      const syncedMiddle = distributeBySpeechActivity(
        middleSlice,
        spanStart,
        spanEnd,
        speechIntervals,
        pauseMidpoints,
        0.4
      );
      for (let m = 0; m < syncedMiddle.length; m++) {
        output[left.pos + 1 + m] = syncedMiddle[m];
      }
      // Make sure right scene meets the last interpolated scene cleanly
      output[right.pos].startTime = output[right.pos - 1].endTime;
    }
  }

  // 4. Fill trailing un-anchored scenes after last anchor
  const last = anchoredPositions[anchoredPositions.length - 1];
  if (last.pos < output.length - 1) {
    const trailingSlice = output.slice(last.pos + 1);
    const spanStart = output[last.pos].endTime;
    const spanEnd = Math.max(spanStart + trailingSlice.length * 0.25, safeTotal);
    const syncedTrailing = distributeBySpeechActivity(
      trailingSlice,
      spanStart,
      spanEnd,
      speechIntervals,
      pauseMidpoints,
      0.4
    );
    for (let i = 0; i < syncedTrailing.length; i++) {
      output[last.pos + 1 + i] = syncedTrailing[i];
    }
  } else {
    // Only stretch the final matched scene to total audio duration if it ends near the end of audio (outro).
    // If the user only pasted a partial script (e.g. first 20 lines of a 196s audio), keep its true spoken end!
    const spokenEnd = output[last.pos].endTime;
    const shouldCoverOutro = safeTotal - spokenEnd <= 10;
    output[last.pos].endTime = shouldCoverOutro
      ? Math.max(round2(output[last.pos].startTime + 0.3), round2(safeTotal))
      : Math.max(round2(output[last.pos].startTime + 0.3), round2(spokenEnd));
  }

  // Final strict monotonicity guard across all scenes
  for (let i = 0; i < output.length; i++) {
    if (i > 0 && output[i].startTime < output[i - 1].endTime) {
      output[i].startTime = output[i - 1].endTime;
    }
    if (output[i].endTime <= output[i].startTime + 0.2) {
      output[i].endTime = round2(output[i].startTime + 0.25);
    }
  }

  return { scenes: output, anchoredCount: anchoredPositions.length };
}

export interface TimedWord {
  raw: string;
  norm: string;
  startSec: number;
  endSec: number;
}

/**
 * Normalizes Bengali & English words so minor ASR orthography differences
 * (e.g. তাঁর/তার, কুপী/কুপি, বঁটি/বটি, হয়ে/হয়ে, দাঁড়িয়ে/দাঁড়িয়ে) match reliably.
 */
export function normalizeAlignmentWord(word: string): string {
  return word
    .normalize('NFC')
    .toLowerCase()
    .replace(/\u09AF\u09BC/g, '\u09DF') // য + ় -> য়
    .replace(/\u09A1\u09BC/g, '\u09DC') // ড + ় -> ড়
    .replace(/\u09A2\u09BC/g, '\u09DD') // ঢ + ় -> ঢ়
    .replace(/\u0981/g, '') // strip chandrabindu (ঁ)
    .replace(/\u09C0/g, '\u09BF') // ী -> ি
    .replace(/\u09C2/g, '\u09C1') // ূ -> ু
    .replace(/\u0988/g, '\u0987') // ঈ -> ই
    .replace(/\u098A/g, '\u0989') // ঊ -> উ
    .replace(/[\u0964\u0965.,;:!?—–\-'"“”‘’()[\]{}/\\]/g, '')
    .trim();
}

function tokenizeAlignmentText(text: string): Array<{ raw: string; norm: string }> {
  const parts = text
    .replace(/[\u0964\u0965.,;:!?—–\-'"“”‘’()[\]{}/\\]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const out: Array<{ raw: string; norm: string }> = [];
  for (const raw of parts) {
    const norm = normalizeAlignmentWord(raw);
    if (norm.length > 0) {
      out.push({ raw, norm });
    }
  }
  return out;
}

/**
 * Distributes transcribed words inside a single ~20s chunk across that chunk's
 * detected active speech intervals (skipping silences/breaths inside the chunk).
 */
export function buildChunkTimedWords(
  transcript: string,
  chunkStartSec: number,
  chunkEndSec: number,
  speechIntervals: SpeechInterval[] = []
): TimedWord[] {
  const tokens = tokenizeAlignmentText(transcript);
  if (tokens.length === 0) return [];

  const safeEnd = Math.max(chunkStartSec + 0.2, chunkEndSec);
  const clipped = clipSpeechIntervals(speechIntervals, chunkStartSec, safeEnd);
  const activeIntervals =
    clipped.length > 0 ? clipped : [{ start: chunkStartSec, end: safeEnd }];
  const totalActive = activeIntervals.reduce((acc, s) => acc + (s.end - s.start), 0);

  const weights = tokens.map((t) => Math.max(1.4, t.norm.length + 0.6));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  const result: TimedWord[] = [];
  let cum = 0;
  for (let i = 0; i < tokens.length; i++) {
    const startPos = (cum / totalWeight) * totalActive;
    cum += weights[i];
    const endPos = (cum / totalWeight) * totalActive;
    const startSec = round2(mapSpeechPosToTime(activeIntervals, startPos));
    const endSec = round2(Math.max(startSec + 0.04, mapSpeechPosToTime(activeIntervals, endPos)));
    result.push({
      raw: tokens[i].raw,
      norm: tokens[i].norm,
      startSec,
      endSec,
    });
  }
  return result;
}

function parseTimestampTokenToSec(raw: string): number | null {
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

/**
 * Parses a timestamped transcript (e.g. `[00:00] ... \n [00:03] ... \n [03:15] ...`)
 * from a long (up to 4-minute) voice part into sub-second global TimedWords snapped to
 * active speech intervals. Falls back cleanly to buildChunkTimedWords if no markers exist.
 */
export function parseTimestampedTranscriptToTimedWords(
  transcript: string,
  chunkGlobalStart: number,
  chunkGlobalEnd: number,
  speechIntervals: SpeechInterval[] = []
): TimedWord[] {
  const safeEnd = Math.max(chunkGlobalStart + 0.2, chunkGlobalEnd);
  const chunkDur = safeEnd - chunkGlobalStart;

  const markerRegex = /\[(\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?)\]/g;
  const rawSegments: Array<{ localStart: number; text: string }> = [];

  let match: RegExpExecArray | null;
  const matches: Array<{ index: number; endIndex: number; sec: number }> = [];
  while ((match = markerRegex.exec(transcript)) !== null) {
    const sec = parseTimestampTokenToSec(match[1]);
    if (sec !== null && sec <= chunkDur + 2) {
      matches.push({
        index: match.index,
        endIndex: match.index + match[0].length,
        sec: Math.min(chunkDur - 0.1, Math.max(0, sec)),
      });
    }
  }

  if (matches.length < 2) {
    return buildChunkTimedWords(transcript, chunkGlobalStart, safeEnd, speechIntervals);
  }

  for (let i = 0; i < matches.length; i++) {
    const textStart = matches[i].endIndex;
    const textEnd = i + 1 < matches.length ? matches[i + 1].index : transcript.length;
    const text = transcript.slice(textStart, textEnd).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const localStart = matches[i].sec;
    // Enforce strictly non-decreasing timestamps
    if (rawSegments.length > 0 && localStart < rawSegments[rawSegments.length - 1].localStart) {
      rawSegments[rawSegments.length - 1].text += ' ' + text;
    } else {
      rawSegments.push({ localStart, text });
    }
  }

  if (rawSegments.length === 0) {
    return buildChunkTimedWords(transcript, chunkGlobalStart, safeEnd, speechIntervals);
  }

  const allWords: TimedWord[] = [];
  for (let i = 0; i < rawSegments.length; i++) {
    const segStart = rawSegments[i].localStart;
    const nextStart = i + 1 < rawSegments.length ? rawSegments[i + 1].localStart : chunkDur;
    const segEnd = Math.max(segStart + 0.25, Math.min(chunkDur, nextStart));

    const segWords = buildChunkTimedWords(
      rawSegments[i].text,
      chunkGlobalStart + segStart,
      chunkGlobalStart + segEnd,
      speechIntervals
    );
    allWords.push(...segWords);
  }

  return allWords;
}

function wordSimilarityScore(a: string, b: string): number {
  if (a === b) return 3.0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen <= 1) return -1.5;
  if (Math.abs(a.length - b.length) > Math.ceil(maxLen * 0.42)) return -1.5;

  // Fast Levenshtein distance for short words
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  const dist = prev[b.length];
  const sim = 1 - dist / maxLen;
  if (sim >= 0.72) return 2.2;
  if (sim >= 0.64 && maxLen >= 4) return 1.6;
  if (sim >= 0.54 && maxLen >= 5) return 0.9;
  return -1.4;
}

/**
 * Aligns a stream of timestamped spoken words (concatenated from transcribed audio chunks)
 * against numbered script lines using banded semi-global sequence alignment.
 * Handles 570+ lines & 3,500+ spoken words in milliseconds with zero cumulative drift.
 */
export function alignTimedWordsToScenes(
  timedWords: TimedWord[],
  lines: Array<{ index: number; text: string }>
): AlignedAnchor[] {
  if (timedWords.length === 0 || lines.length === 0) return [];

  interface ScriptWordRef {
    norm: string;
    sceneIndex: number;
    linePos: number;
  }

  const scriptWords: ScriptWordRef[] = [];
  const lineWordBounds = new Map<number, { firstWord: number; lastWord: number }>();

  lines.forEach((line, linePos) => {
    const tokens = tokenizeAlignmentText(line.text);
    if (tokens.length === 0) return;
    const firstWord = scriptWords.length;
    for (const tok of tokens) {
      scriptWords.push({
        norm: tok.norm,
        sceneIndex: line.index,
        linePos,
      });
    }
    lineWordBounds.set(line.index, {
      firstWord,
      lastWord: scriptWords.length - 1,
    });
  });

  const N = timedWords.length;
  const M = scriptWords.length;
  if (M === 0) return [];

  // Process in overlapping windows of spoken words so memory stays tiny even for 20-minute videos
  const matchedWordTimes = new Map<number, { startSec: number; endSec: number }>();
  const WINDOW_SPOKEN = 140;
  const STEP_SPOKEN = 110;
  let scriptCursor = 0;

  for (let wStart = 0; wStart < N; wStart += STEP_SPOKEN) {
    const wEnd = Math.min(N, wStart + WINDOW_SPOKEN);
    const tSlice = timedWords.slice(wStart, wEnd);
    const n = tSlice.length;
    if (n === 0) break;

    // Candidate script slice around current scriptCursor
    const sStart = Math.max(0, scriptCursor - 25);
    const sEnd = Math.min(M, Math.max(scriptCursor + Math.ceil(n * 2.2) + 80, sStart + 260));
    const sSlice = scriptWords.slice(sStart, sEnd);
    const m = sSlice.length;
    if (m === 0) break;

    const GAP_T = -1.1;
    const GAP_S = -1.1;
    const cols = m + 1;
    const dp = new Float32Array((n + 1) * cols);
    const trace = new Uint8Array((n + 1) * cols); // 1=diag, 2=up(skip T), 3=left(skip S)

    // Semi-global: free start anywhere in script slice (row 0 = 0), mild skip cost in T
    for (let i = 1; i <= n; i++) {
      dp[i * cols] = i * -0.4;
      trace[i * cols] = 2;
    }

    let bestScore = -1e9;
    let bestI = n;
    let bestJ = 0;

    for (let i = 1; i <= n; i++) {
      const tNorm = tSlice[i - 1].norm;
      const rowOff = i * cols;
      const prevRowOff = (i - 1) * cols;

      for (let j = 1; j <= m; j++) {
        const diag = dp[prevRowOff + (j - 1)] + wordSimilarityScore(tNorm, sSlice[j - 1].norm);
        const up = dp[prevRowOff + j] + GAP_T;
        const left = dp[rowOff + (j - 1)] + GAP_S;

        if (diag >= up && diag >= left) {
          dp[rowOff + j] = diag;
          trace[rowOff + j] = 1;
        } else if (up >= left) {
          dp[rowOff + j] = up;
          trace[rowOff + j] = 2;
        } else {
          dp[rowOff + j] = left;
          trace[rowOff + j] = 3;
        }

        if (i === n && dp[rowOff + j] > bestScore) {
          bestScore = dp[rowOff + j];
          bestI = i;
          bestJ = j;
        }
      }
      // Also allow ending slightly before end of spoken window if script ends early (partial script!)
      if (dp[rowOff + m] > bestScore) {
        bestScore = dp[rowOff + m];
        bestI = i;
        bestJ = m;
      }
    }

    if (bestScore < Math.max(3.5, Math.min(n, m) * 0.25)) {
      continue;
    }

    // Backtrack aligned word pairs
    let ci = bestI;
    let cj = bestJ;
    let maxMatchedScriptIdx = -1;
    let matchedCountInWindow = 0;

    while (ci > 0 && cj > 0) {
      const dir = trace[ci * cols + cj];
      if (dir === 1) {
        const score = wordSimilarityScore(tSlice[ci - 1].norm, sSlice[cj - 1].norm);
        if (score > 0) {
          const globalScriptIdx = sStart + (cj - 1);
          const tw = tSlice[ci - 1];
          if (!matchedWordTimes.has(globalScriptIdx)) {
            matchedWordTimes.set(globalScriptIdx, {
              startSec: tw.startSec,
              endSec: tw.endSec,
            });
          }
          if (globalScriptIdx > maxMatchedScriptIdx) {
            maxMatchedScriptIdx = globalScriptIdx;
          }
          matchedCountInWindow++;
        }
        ci--;
        cj--;
      } else if (dir === 2) {
        ci--;
      } else {
        cj--;
      }
    }

    if (matchedCountInWindow >= 3 && maxMatchedScriptIdx >= 0) {
      scriptCursor = Math.max(scriptCursor, maxMatchedScriptIdx - 20);
    }
    if (wEnd >= N) break;
  }

  // Convert per-word matched timestamps into clean per-scene anchors
  const anchors: AlignedAnchor[] = [];
  for (const line of lines) {
    const bounds = lineWordBounds.get(line.index);
    if (!bounds) continue;
    const totalLineWords = bounds.lastWord - bounds.firstWord + 1;

    let firstMatchedPos = -1;
    let lastMatchedPos = -1;
    let matchedInLine = 0;

    for (let w = bounds.firstWord; w <= bounds.lastWord; w++) {
      if (matchedWordTimes.has(w)) {
        if (firstMatchedPos === -1) firstMatchedPos = w;
        lastMatchedPos = w;
        matchedInLine++;
      }
    }

    // Require at least 1 matched word (and >= 35% of words for longer lines)
    if (matchedInLine === 0 || (totalLineWords >= 4 && matchedInLine / totalLineWords < 0.35)) {
      continue;
    }

    const firstTime = matchedWordTimes.get(firstMatchedPos)!;
    const lastTime = matchedWordTimes.get(lastMatchedPos)!;

    // Gently extrapolate leading/trailing unmatched words of the same line using local speaking rate
    const coveredWords = Math.max(1, lastMatchedPos - firstMatchedPos + 1);
    const avgWordDur = Math.max(
      0.16,
      Math.min(0.65, (lastTime.endSec - firstTime.startSec) / coveredWords)
    );
    const missingLeading = firstMatchedPos - bounds.firstWord;
    const missingTrailing = bounds.lastWord - lastMatchedPos;

    const estStart = Math.max(0, round2(firstTime.startSec - missingLeading * avgWordDur));
    const estEnd = round2(
      Math.max(estStart + 0.25, lastTime.endSec + missingTrailing * avgWordDur)
    );

    anchors.push({
      sceneIndex: line.index,
      startSec: estStart,
      endSec: estEnd,
    });
  }

  return anchors;
}

/**
 * Syncs scenes strictly inside each VoicePart's time window when the user has specified
 * per-part starting scene numbers (e.g. Part 1 = #1..115, Part 2 = #116..230, ...).
 */
export function distributeByPartSceneRanges(
  scenes: SceneItem[],
  voiceParts: VoicePart[],
  speechIntervals: SpeechInterval[],
  pauseMidpoints: number[]
): SceneItem[] {
  if (scenes.length === 0 || voiceParts.length === 0) return scenes;

  const pinnedParts = voiceParts
    .filter((vp) => typeof vp.startSceneIndex === 'number' && vp.startSceneIndex > 0 && vp.duration > 0)
    .sort((a, b) => a.startOffset - b.startOffset);

  if (pinnedParts.length === 0) {
    const totalDur = voiceParts[voiceParts.length - 1].endOffset;
    return distributeBySpeechActivity(scenes, 0, totalDur, speechIntervals, pauseMidpoints);
  }

  const output = scenes.map((s) => ({ ...s }));

  for (let p = 0; p < pinnedParts.length; p++) {
    const part = pinnedParts[p];
    const startIdx = part.startSceneIndex!;
    const nextPinnedStart = pinnedParts[p + 1]?.startSceneIndex;
    const endIdx =
      part.endSceneIndex ??
      (nextPinnedStart ? nextPinnedStart - 1 : output[output.length - 1].index);

    const matchingIndices: number[] = [];
    for (let i = 0; i < output.length; i++) {
      if (output[i].index >= startIdx && output[i].index <= endIdx) {
        matchingIndices.push(i);
      }
    }
    if (matchingIndices.length === 0) continue;

    const slice = matchingIndices.map((idx) => output[idx]);
    const synced = distributeBySpeechActivity(
      slice,
      part.startOffset,
      part.endOffset,
      speechIntervals,
      pauseMidpoints,
      0.55
    );
    matchingIndices.forEach((idx, k) => {
      output[idx] = synced[k];
    });
  }

  return output;
}

/**
 * Shifts timings by `offsetSec` for all scenes starting at `fromIndex` (default: all scenes).
 */
export function nudgeSceneTimings(
  scenes: SceneItem[],
  offsetSec: number,
  fromPosition = 0
): SceneItem[] {
  if (scenes.length === 0 || offsetSec === 0) return scenes;
  const startPos = Math.max(0, Math.min(scenes.length - 1, fromPosition));
  const result = scenes.map((s) => ({ ...s }));

  for (let i = startPos; i < result.length; i++) {
    const minStart = i > 0 ? result[i - 1].endTime : 0;
    const dur = Math.max(0.25, result[i].endTime - result[i].startTime);
    const shiftedStart = Math.max(minStart, round2(result[i].startTime + offsetSec));
    result[i].startTime = shiftedStart;
    result[i].endTime = round2(shiftedStart + dur);
  }

  if (startPos > 0) {
    result[startPos - 1].endTime = Math.max(
      round2(result[startPos - 1].startTime + 0.25),
      result[startPos].startTime
    );
  }

  return result;
}

/**
 * Locks a specific scene's startTime right at the user's current playhead (`targetStartSec`),
 * keeping all earlier scenes intact and cleanly re-syncing all following scenes up to `totalDuration`.
 */
export function anchorSceneAtTime(
  scenes: SceneItem[],
  sceneId: string,
  targetStartSec: number,
  totalDuration: number,
  speechIntervals: SpeechInterval[] = [],
  pauseMidpoints: number[] = []
): SceneItem[] {
  const idx = scenes.findIndex((s) => s.id === sceneId);
  if (idx < 0) return scenes;

  const minAllowed = idx > 0 ? scenes[idx - 1].startTime + 0.3 : 0;
  const clampedStart = round2(Math.max(minAllowed, targetStartSec));

  const before = scenes.slice(0, idx).map((s) => ({ ...s }));
  if (before.length > 0) {
    before[before.length - 1].endTime = clampedStart;
  }

  const remaining = scenes.slice(idx);
  const safeEnd = Math.max(clampedStart + remaining.length * 0.25, totalDuration);
  const syncedRemaining = distributeBySpeechActivity(
    remaining,
    clampedStart,
    safeEnd,
    speechIntervals,
    pauseMidpoints,
    0.55
  );

  return [...before, ...syncedRemaining];
}
