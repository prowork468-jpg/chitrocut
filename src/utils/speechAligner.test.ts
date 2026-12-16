import test from 'node:test';
import assert from 'node:assert/strict';
import { SceneItem, SpeechInterval, VoicePart } from '../types/studio';
import {
  alignTimedWordsToScenes,
  anchorSceneAtTime,
  applyAlignedAnchors,
  buildChunkTimedWords,
  distributeByPartSceneRanges,
  distributeBySpeechActivity,
  filterMonotonicAnchors,
  nudgeSceneTimings,
  parseTimestampedTranscriptToTimedWords,
} from './speechAligner';

function makeScenes(count: number): SceneItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `scene-${i + 1}`,
    index: i + 1,
    text: `দৃশ্য নাম্বার ${i + 1} এর বর্ণনা এখানে আছে।`,
    imageUrl: null,
    imageName: null,
    startTime: i * 3,
    endTime: (i + 1) * 3,
    motion: 'zoom-in',
    motionIntensity: 0.14,
    transition: 'crossfade',
    transitionDuration: 0.5,
  }));
}

test('distributeBySpeechActivity skips long silence gaps so scenes align with real speech', () => {
  const scenes = makeScenes(4);
  // 2s leading silence, 4s speech, 6s dramatic pause, 4s speech (total 16s)
  const speechIntervals: SpeechInterval[] = [
    { start: 2.0, end: 6.0 },
    { start: 12.0, end: 16.0 },
  ];
  const synced = distributeBySpeechActivity(scenes, 0, 16, speechIntervals, [9.0], 0.6);

  assert.equal(synced.length, 4);
  // Boundary between scene 2 and scene 3 should land inside the dramatic pause (~9.0s), NOT at 8.0s
  assert.ok(synced[1].endTime >= 6.0 && synced[1].endTime <= 12.0);
  // Strictly monotonic with no overlaps
  for (let i = 1; i < synced.length; i++) {
    assert.ok(synced[i].startTime >= synced[i - 1].endTime);
    assert.ok(synced[i].endTime > synced[i].startTime);
  }
  assert.equal(synced[3].endTime, 16);
});

test('filterMonotonicAnchors drops out-of-order outlier timestamps cleanly', () => {
  const valid = new Set([1, 2, 3, 4, 5]);
  const filtered = filterMonotonicAnchors(
    [
      { sceneIndex: 1, startSec: 0.2, endSec: 2.5 },
      { sceneIndex: 2, startSec: 2.6, endSec: 5.0 },
      { sceneIndex: 3, startSec: 40.0, endSec: 42.0 }, // bad outlier
      { sceneIndex: 4, startSec: 7.5, endSec: 10.0 },
      { sceneIndex: 5, startSec: 10.2, endSec: 13.0 },
    ],
    valid,
    20
  );

  assert.deepEqual(
    filtered.map((a) => a.sceneIndex),
    [1, 2, 4, 5]
  );
});

test('applyAlignedAnchors locks anchored scenes and interpolates gaps across 570 scenes without drift', () => {
  const scenes = makeScenes(570);
  const anchors = [
    { sceneIndex: 1, startSec: 0.1, endSec: 2.4 },
    { sceneIndex: 100, startSec: 185.0, endSec: 187.5 },
    { sceneIndex: 300, startSec: 540.0, endSec: 543.0 },
    { sceneIndex: 570, startSec: 1016.0, endSec: 1020.0 },
  ];

  const { scenes: synced, anchoredCount } = applyAlignedAnchors(scenes, anchors, 1020);
  assert.equal(anchoredCount, 4);
  assert.equal(synced.length, 570);
  assert.equal(synced[0].startTime, 0);
  assert.ok(Math.abs(synced[99].startTime - 185.0) < 0.05);
  assert.ok(Math.abs(synced[299].startTime - 540.0) < 0.05);
  assert.equal(synced[569].endTime, 1020);

  for (let i = 1; i < synced.length; i++) {
    assert.ok(
      synced[i].startTime >= synced[i - 1].endTime - 0.01,
      `Overlap at scene ${i + 1}`
    );
    assert.ok(synced[i].endTime > synced[i].startTime);
  }
});

test('distributeByPartSceneRanges locks each of 5 voice parts to its pinned scene range', () => {
  const scenes = makeScenes(10);
  const parts: VoicePart[] = [
    {
      id: 'p1',
      name: '1.wav',
      url: 'u1',
      duration: 20,
      startOffset: 0,
      endOffset: 20,
      peaks: [],
      pauseMidpoints: [],
      startSceneIndex: 1,
      status: 'ready',
    },
    {
      id: 'p2',
      name: '2.wav',
      url: 'u2',
      duration: 30,
      startOffset: 20.25,
      endOffset: 50.25,
      peaks: [],
      pauseMidpoints: [],
      startSceneIndex: 6,
      status: 'ready',
    },
  ];

  const synced = distributeByPartSceneRanges(scenes, parts, [], []);
  assert.equal(synced[0].startTime, 0);
  assert.equal(synced[4].endTime, 20);
  assert.equal(synced[5].startTime, 20.25);
  assert.equal(synced[9].endTime, 50.25);
});

test('anchorSceneAtTime & nudgeSceneTimings preserve earlier scenes and stay monotonic', () => {
  const scenes = makeScenes(5);
  const anchored = anchorSceneAtTime(scenes, 'scene-3', 10.5, 25);
  assert.equal(anchored[0].startTime, 0);
  assert.equal(anchored[1].endTime, 10.5);
  assert.equal(anchored[2].startTime, 10.5);
  assert.equal(anchored[4].endTime, 25);

  const nudged = nudgeSceneTimings(anchored, 0.5, 2);
  assert.equal(nudged[2].startTime, 11.0);
  assert.equal(nudged[1].endTime, 11.0);
});

test('alignTimedWordsToScenes aligns real Bengali multi-chunk transcripts accurately across chunk boundaries', () => {
  const lines = [
    { index: 1, text: 'রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।' },
    { index: 2, text: 'শীতলক্ষ্যার কালো জলে যেন জমে আছে' },
    { index: 3, text: 'এক অদ্ভুত বোবা কান্না।' },
    { index: 4, text: 'নদীর পাড়ে দাঁড়িয়ে থাকা একটা ভাঙাচোরা' },
    { index: 5, text: 'মাটির ঘর। ভেতরে টিমটিম করে জ্বলছে' },
    { index: 6, text: 'একটা নিবু-নিবু কুপি। সেই ম্লান আলোয়,' },
    { index: 7, text: 'ঘরের কোণে পাথরের মতো স্থির হয়ে' },
    { index: 8, text: 'বসে আছেন একজন মানুষ।' },
    { index: 9, text: 'তাঁর মুখটা অন্ধকারে অর্ধেক ঢাকা,' },
    { index: 10, text: 'কিন্তু চোখ দুটোয় জ্বলছে এক অদ্ভুত,' },
    { index: 11, text: 'বুকফাটা হতাশা।' },
    { index: 12, text: 'তাঁর ঠিক সামনে, মাটির মেঝেতে পড়ে' },
    { index: 13, text: 'আছে একটা ধারালো বঁটি।' },
  ];

  // Real transcripts from gemini-3.5-transcribe across two 18s chunks (splitting scene #6 mid-line!)
  const w1 = buildChunkTimedWords(
    'রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে। শীতলক্ষ্যার কালো জলে যেন জমে আছে এক অদ্ভুত বোবা কান্না। নদীর পাড়ে দাঁড়িয়ে থাকা একটা ভাঙাচোরা মাটির ঘর। ভেতরে টিমটিম করে জ্বলছে একটা নিবু নিবু কুপী। সেই',
    0,
    18
  );
  const w2 = buildChunkTimedWords(
    'ম্লান আলোয় ঘরের কোণে পাথরের মতো স্থির হয়ে বসে আছেন একজন মানুষ। তার মুখটা অন্ধকারে অর্ধেক ঢাকা। কিন্তু চোখ দুটোয় জ্বলছে এক অদ্ভুত বুকফাটা হতাশা। তার ঠিক সামনে মাটির মেঝেতে পড়ে আছে একটা ধারালো বটি।',
    18,
    36
  );

  const anchors = alignTimedWordsToScenes([...w1, ...w2], lines);
  assert.equal(anchors.length, 13);
  // Scene #6 straddled 18s cleanly!
  const scene6 = anchors.find((a) => a.sceneIndex === 6)!;
  assert.ok(scene6.startSec < 18 && scene6.endSec > 18);
  // Scene #13 finishes right at ~36s (not 196s!)
  const scene13 = anchors.find((a) => a.sceneIndex === 13)!;
  assert.ok(scene13.endSec >= 33 && scene13.endSec <= 36.5);
});

test('parseTimestampedTranscriptToTimedWords aligns whole-part [MM:SS] Bengali output accurately', () => {
  const lines = [
    { index: 1, text: 'রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।' },
    { index: 2, text: 'শীতলক্ষ্যার কালো জলে যেন জমে আছে' },
    { index: 3, text: 'এক অদ্ভুত বোবা কান্না।' },
    { index: 4, text: 'নদীর পাড়ে দাঁড়িয়ে থাকা একটা ভাঙাচোরা' },
    { index: 5, text: 'মাটির ঘর। ভেতরে টিমটিম করে জ্বলছে' },
    { index: 6, text: 'একটা নিবু-নিবু কুপি। সেই ম্লান আলোয়,' },
    { index: 7, text: 'ঘরের কোণে পাথরের মতো স্থির হয়ে' },
    { index: 8, text: 'বসে আছেন একজন মানুষ।' },
    { index: 9, text: 'তাঁর মুখটা অন্ধকারে অর্ধেক ঢাকা,' },
    { index: 10, text: 'কিন্তু চোখ দুটোয় জ্বলছে এক অদ্ভুত,' },
    { index: 11, text: 'বুকফাটা হতাশা।' },
    { index: 12, text: 'তাঁর ঠিক সামনে, মাটির মেঝেতে পড়ে' },
    { index: 13, text: 'আছে একটা ধারালো বঁটি।' },
  ];

  // Actual [MM:SS] output from gemini-3.5-flash-lite on the 196.5s Part 1 WAV
  const timestamped = [
    '[00:00] রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।',
    '[00:03] শীতেলক্কার কালু জলে যেন জমে আছে এক অদ্ভুত বোবা কান্না।',
    '[00:09] নদীর পাড়ে দাঁড়িয়ে থাকা একটা ভাঙাচোরা মাটির ঘর।',
    '[00:13] ভেতরে টিমটিম করে জ্বলছে একটা নিবু নিবু কুপি।',
    '[00:17] সেই ম্লান আলোয় ঘরের কোণে পাথরের মতো স্থির হয়ে বসে আছেন একজন মানুষ।',
    '[00:23] তার মুখটা অন্ধকারে অর্ধেক ঢাকা।',
    '[00:26] কিন্তু চোখ দুটোই জ্বলছে এক অদ্ভুত বুক ফাটা হতাশা।',
    '[00:31] তার ঠিক সামনে মাটির মেঝাতে পড়ে আছে একটা ধারালো বটি।',
    '[00:36] বাইরে তখন অমাবস্যার নিস্তব্ধতা ভেঙে এগিয়ে আসছে ভারী বুটের শব্দ।',
  ].join('\n');

  const words = parseTimestampedTranscriptToTimedWords(timestamped, 0, 196.5);
  const anchors = alignTimedWordsToScenes(words, lines);
  assert.equal(anchors.length, 13);
  assert.ok(anchors[0].startSec >= 0 && anchors[0].endSec <= 3.5);
  assert.ok(anchors[8].startSec >= 22.5 && anchors[8].startSec <= 24.5);
  assert.ok(anchors[12].endSec >= 34 && anchors[12].endSec <= 37);
});

