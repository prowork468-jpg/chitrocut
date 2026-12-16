export interface AudioWavChunk {
  partId: string;
  partIndex: number;
  chunkIndex: number;
  globalStartSec: number;
  globalEndSec: number;
  durationSec: number;
  base64Wav: string;
}

/**
 * Encodes mono Float32 PCM samples downsampled to 8 kHz 16-bit PCM WAV (base64).
 * 45 seconds of 8 kHz mono WAV is ~720 KB (~960 KB base64) — fast to transmit and
 * crystal clear for Bengali & English speech-to-script forced alignment.
 */
function encodeDownsampledWavBase64(
  samples: Float32Array,
  sourceRate: number,
  targetRate = 8000
): string {
  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const buffer = new ArrayBuffer(44 + outLength * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + outLength * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, outLength * 2, true);

  let offset = 44;
  for (let i = 0; i < outLength; i++) {
    const srcStart = Math.floor(i * ratio);
    const srcEnd = Math.min(samples.length, Math.max(srcStart + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = srcStart; j < srcEnd; j++) {
      sum += samples[j];
    }
    const avg = Math.max(-1, Math.min(1, sum / (srcEnd - srcStart)));
    view.setInt16(offset, avg < 0 ? avg * 0x8000 : avg * 0x7fff, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Decodes a VoicePart URL and splits it cleanly at detected silence pauses into ~210s (3.5 min)
 * compact 8 kHz mono WAV chunks so each voice part typically needs only 1 API request.
 */
export async function sliceAudioPartToWavChunks(
  audioUrl: string,
  partId: string,
  partIndex: number,
  partStartOffset: number,
  localPauseMidpoints: number[],
  targetChunkSec = 210
): Promise<AudioWavChunk[]> {
  const resp = await fetch(audioUrl);
  if (!resp.ok) {
    throw new Error(`Unable to read audio part (${resp.status})`);
  }
  const arrayBuffer = await resp.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;

    // Pick clean cut boundaries near every targetChunkSec snapped to a silence pause.
    // Parts up to targetChunkSec + 35s (e.g. up to ~4 min) stay as a single clean chunk!
    const cuts: number[] = [0];
    let cursor = 0;
    const minChunk = Math.max(30, targetChunkSec * 0.5);
    const searchWindow = Math.min(20, Math.max(6, targetChunkSec * 0.12));
    const tailGrace = Math.min(35, targetChunkSec * 0.2);
    while (cursor + targetChunkSec + tailGrace < duration) {
      const ideal = cursor + targetChunkSec;
      let chosen = ideal;
      let bestDist = searchWindow;
      for (const p of localPauseMidpoints) {
        if (p <= cursor + minChunk || p >= duration - 8) continue;
        const d = Math.abs(p - ideal);
        if (d < bestDist) {
          bestDist = d;
          chosen = p;
        }
      }
      cuts.push(chosen);
      cursor = chosen;
    }
    cuts.push(duration);

    const chunks: AudioWavChunk[] = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const localStart = cuts[i];
      const localEnd = cuts[i + 1];
      const s0 = Math.max(0, Math.floor(localStart * sampleRate));
      const s1 = Math.min(channelData.length, Math.floor(localEnd * sampleRate));
      if (s1 - s0 < sampleRate * 0.2) continue;

      const slice = channelData.subarray(s0, s1);
      const base64Wav = encodeDownsampledWavBase64(slice, sampleRate, 8000);
      chunks.push({
        partId,
        partIndex,
        chunkIndex: i,
        globalStartSec: Math.round((partStartOffset + localStart) * 100) / 100,
        globalEndSec: Math.round((partStartOffset + localEnd) * 100) / 100,
        durationSec: Math.round((localEnd - localStart) * 100) / 100,
        base64Wav,
      });
    }

    return chunks;
  } finally {
    await ctx.close();
  }
}
