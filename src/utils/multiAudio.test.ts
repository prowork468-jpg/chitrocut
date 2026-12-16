import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMasterWaveformPeaks,
  computeVoiceTimeline,
  reorderVoiceParts,
  resolveVoicePartAtTime,
  sortVoiceFiles,
} from './multiAudio';
import { VoicePart } from '../types/studio';

function makePart(id: string, name: string, duration: number, pauses: number[] = []): VoicePart {
  return {
    id,
    name,
    url: `blob:${id}`,
    duration,
    startOffset: 0,
    endOffset: duration,
    peaks: [0.2, 0.8, 0.5, 0.9],
    pauseMidpoints: pauses,
    status: 'ready',
  };
}

test('computeVoiceTimeline stitches 5 voice parts sequentially with gaps and pause offsets', () => {
  const input = [
    makePart('p1', '1.wav', 10, [3.2, 7.5]),
    makePart('p2', '2.wav', 12, [4.0]),
    makePart('p3', '3.wav', 8, []),
    makePart('p4', '4.wav', 15, [6.5]),
    makePart('p5', '5.wav', 5, [2.0]),
  ];
  const summary = computeVoiceTimeline(input, 0.5);
  assert.equal(summary.parts.length, 5);
  assert.equal(summary.parts[0].startOffset, 0);
  assert.equal(summary.parts[0].endOffset, 10);
  assert.equal(summary.parts[1].startOffset, 10.5);
  assert.equal(summary.parts[1].endOffset, 22.5);
  assert.equal(summary.parts[4].endOffset, 52);
  assert.equal(summary.totalDuration, 52);
  // Part 2 local pause at 4.0 shifts to 14.5
  assert.ok(summary.combinedPauses.includes(14.5));
});

test('resolveVoicePartAtTime returns exact active part, localTime, and inter-part gaps', () => {
  const { parts } = computeVoiceTimeline(
    [makePart('p1', '1.wav', 10), makePart('p2', '2.wav', 10)],
    0.5
  );

  const inFirst = resolveVoicePartAtTime(parts, 4.2);
  assert.equal(inFirst.part?.id, 'p1');
  assert.equal(inFirst.localTime, 4.2);
  assert.equal(inFirst.inGap, false);

  const inGap = resolveVoicePartAtTime(parts, 10.2);
  assert.equal(inGap.part, null);
  assert.equal(inGap.inGap, true);

  const inSecond = resolveVoicePartAtTime(parts, 13.5);
  assert.equal(inSecond.part?.id, 'p2');
  assert.equal(inSecond.localTime, 3.0);
  assert.equal(inSecond.inGap, false);
});

test('sortVoiceFiles naturally orders 5 parts with English and Bengali digits', () => {
  const files = [
    { name: 'part_5.wav' },
    { name: '2_voice.mp3' },
    { name: '১_intro.wav' },
    { name: '4.m4a' },
    { name: '3_middle.wav' },
  ];
  const sorted = sortVoiceFiles(files).map((f) => f.name);
  assert.deepEqual(sorted, [
    '১_intro.wav',
    '2_voice.mp3',
    '3_middle.wav',
    '4.m4a',
    'part_5.wav',
  ]);
});

test('reorderVoiceParts and buildMasterWaveformPeaks work cleanly', () => {
  const parts = [makePart('a', '1.wav', 10), makePart('b', '2.wav', 10)];
  const reordered = reorderVoiceParts(parts, 0, 1);
  assert.equal(reordered[0].id, 'b');
  assert.equal(reordered[1].id, 'a');

  const summary = computeVoiceTimeline(reordered, 0);
  const bars = buildMasterWaveformPeaks(summary.parts, summary.totalDuration, 20);
  assert.equal(bars.length, 20);
  assert.ok(bars.some((v) => v > 0.5));
});
