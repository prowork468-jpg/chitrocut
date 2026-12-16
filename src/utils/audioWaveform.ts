import { SpeechInterval } from '../types/studio';

export interface AudioAnalysisResult {
  duration: number;
  peaks: number[]; // Normalized 0..1 amplitude bars for timeline waveform
  pauseMidpoints: number[]; // Detected silence midpoints in seconds for smart auto-sync
  speechIntervals: SpeechInterval[]; // Active spoken intervals (skipping silences & breaths)
}

/**
 * Decodes an audio file URL using Web Audio API to produce timeline waveform peaks,
 * adaptive voice-activity speech intervals, and natural speech pause midpoints.
 */
export async function analyzeAudioTrack(
  audioUrl: string,
  barCount = 480
): Promise<AudioAnalysisResult> {
  const response = await fetch(audioUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch audio (${response.status})`);
  }
  const arrayBuffer = await response.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;

    // 1. Compute normalized waveform peaks
    const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
    const peaks: number[] = [];
    let maxPeak = 0.001;

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(channelData.length, start + blockSize);
      let peak = 0;
      const step = Math.max(1, Math.floor((end - start) / 64));
      for (let j = start; j < end; j += step) {
        const v = Math.abs(channelData[j]);
        if (v > peak) peak = v;
      }
      if (peak > maxPeak) maxPeak = peak;
      peaks.push(peak);
    }

    const normalizedPeaks = peaks.map((p) => Math.min(1, p / maxPeak));

    // 2. Adaptive Voice Activity Detection (50ms frames)
    const windowSec = 0.05;
    const winSamples = Math.max(1, Math.floor(sampleRate * windowSec));
    const frameRms: number[] = [];

    for (let s = 0; s < channelData.length; s += winSamples) {
      const end = Math.min(channelData.length, s + winSamples);
      let sumSq = 0;
      const step = Math.max(1, Math.floor((end - s) / 48));
      let count = 0;
      for (let j = s; j < end; j += step) {
        const val = channelData[j];
        sumSq += val * val;
        count += 1;
      }
      frameRms.push(Math.sqrt(sumSq / Math.max(1, count)));
    }

    // Estimate noise floor from 15th percentile & speech peak from 90th percentile
    const sortedRms = [...frameRms].sort((a, b) => a - b);
    const p15 = sortedRms[Math.floor(sortedRms.length * 0.15)] ?? 0;
    const p90 = sortedRms[Math.floor(sortedRms.length * 0.9)] ?? 0.08;
    const threshold = Math.max(0.012, Math.min(0.06, p15 * 2.2 + (p90 - p15) * 0.14));

    const pauseMidpoints: number[] = [];
    const rawSpeech: SpeechInterval[] = [];

    let inSilence = false;
    let silenceStart = 0;
    let inSpeech = false;
    let speechStart = 0;

    for (let f = 0; f < frameRms.length; f++) {
      const t = f * windowSec;
      const isSilent = frameRms[f] < threshold;

      if (isSilent) {
        if (!inSilence) {
          inSilence = true;
          silenceStart = t;
        }
        if (inSpeech) {
          rawSpeech.push({ start: speechStart, end: t });
          inSpeech = false;
        }
      } else {
        if (inSilence) {
          const silenceDur = t - silenceStart;
          if (silenceDur >= 0.22 && silenceStart > 0.05) {
            pauseMidpoints.push(Math.round(((silenceStart + t) / 2) * 100) / 100);
          }
          inSilence = false;
        }
        if (!inSpeech) {
          inSpeech = true;
          speechStart = t;
        }
      }
    }

    if (inSpeech) {
      rawSpeech.push({ start: speechStart, end: duration });
    }

    // Merge speech segments separated by brief consonant gaps (< 0.20s)
    const speechIntervals: SpeechInterval[] = [];
    for (const seg of rawSpeech) {
      if (seg.end - seg.start < 0.06) continue;
      const prev = speechIntervals[speechIntervals.length - 1];
      if (prev && seg.start - prev.end < 0.2) {
        prev.end = seg.end;
      } else {
        speechIntervals.push({
          start: Math.round(seg.start * 100) / 100,
          end: Math.round(seg.end * 100) / 100,
        });
      }
    }

    return {
      duration,
      peaks: normalizedPeaks,
      pauseMidpoints,
      speechIntervals,
    };
  } finally {
    await ctx.close();
  }
}
