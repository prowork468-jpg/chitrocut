import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractImageNumber,
  parseNumberedScript,
  mergeScriptIntoScenes,
  matchBatchImagesToScenes,
  distributeSceneTimings,
  generateSrtContent,
} from './scriptParser';
import { INITIAL_MUSLIN_PROJECT, INITIAL_MUSLIN_SCRIPT } from '../data/muslinProject';

test('parseNumberedScript parses 20 Bengali numbered lines accurately', () => {
  const parsed = parseNumberedScript(INITIAL_MUSLIN_SCRIPT);
  assert.equal(parsed.length, 20);
  assert.equal(parsed[0].index, 1);
  assert.equal(parsed[0].text, 'রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।');
  assert.equal(parsed[19].index, 20);
  assert.equal(parsed[19].text, 'চাবুকের বৃষ্টি, নামবে অন্ধকার কুঠির');
});

test('parseNumberedScript supports Bengali digits and explicit timestamps', () => {
  const sample = `১. প্রথম লাইন\n2 | 00:05 - 00:09.5 | দ্বিতীয় লাইন\n21. [01:00 - 01:04] একুশ নাম্বার দৃশ্য`;
  const parsed = parseNumberedScript(sample);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].index, 1);
  assert.equal(parsed[1].startTime, 5);
  assert.equal(parsed[1].endTime, 9.5);
  assert.equal(parsed[2].index, 21);
  assert.equal(parsed[2].startTime, 60);
  assert.equal(parsed[2].endTime, 64);
});

test('extractImageNumber extracts numbers from padded, hashed, and 500+ filenames', () => {
  assert.equal(extractImageNumber('001_e4badb14_b669f07d.jpg'), 1);
  assert.equal(extractImageNumber('020_4cbf8663_760e727b.jpg'), 20);
  assert.equal(extractImageNumber('512.png'), 512);
  assert.equal(extractImageNumber('scene_045.webp'), 45);
  assert.equal(extractImageNumber('৫০৫.jpg'), 505);
  assert.equal(extractImageNumber('background_texture.png'), null);
});

test('mergeScriptIntoScenes scales from 20 to 25 scenes while keeping matched images', () => {
  const batchLines = parseNumberedScript(
    `21. নতুন দৃশ্য একুশ\n22. নতুন দৃশ্য বাইশ\n23. তেইশ\n24. চব্বিশ\n25. পঁচিশ`
  );
  const merged = mergeScriptIntoScenes(INITIAL_MUSLIN_PROJECT.scenes, batchLines);
  assert.equal(merged.length, 25);
  assert.equal(merged[0].imageUrl, '/assets/aistudio/001_e4badb14_b669f07d.jpg');
  assert.equal(merged[20].index, 21);
  assert.equal(merged[20].text, 'নতুন দৃশ্য একুশ');
  assert.equal(merged[20].startTime, 58.6);
});

test('matchBatchImagesToScenes matches out-of-order batch uploads by number', () => {
  const result = matchBatchImagesToScenes(INITIAL_MUSLIN_PROJECT.scenes, [
    { name: '025_frame.jpg', url: 'blob:25' },
    { name: '021_frame.jpg', url: 'blob:21' },
    { name: '002_override.jpg', url: 'blob:2' },
    { name: 'no_number.jpg', url: 'blob:none' },
  ]);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.createdCount, 2);
  assert.deepEqual(result.unmatchedFiles, ['no_number.jpg']);
  const s2 = result.updatedScenes.find((s) => s.index === 2);
  const s21 = result.updatedScenes.find((s) => s.index === 21);
  assert.equal(s2?.imageUrl, 'blob:2');
  assert.equal(s21?.imageUrl, 'blob:21');
});

test('distributeSceneTimings snaps to audio pauses without overlaps', () => {
  const subset = INITIAL_MUSLIN_PROJECT.scenes.slice(0, 4);
  const distributed = distributeSceneTimings(subset, 0, 12, [3.1, 6.2, 9.1], 0.8);
  assert.equal(distributed.length, 4);
  assert.equal(distributed[0].startTime, 0);
  assert.equal(distributed[3].endTime, 12);
  for (let i = 0; i < distributed.length; i++) {
    assert.ok(distributed[i].endTime > distributed[i].startTime);
    if (i > 0) {
      assert.equal(distributed[i].startTime, distributed[i - 1].endTime);
    }
  }
});

test('generateSrtContent produces valid SRT blocks', () => {
  const srt = generateSrtContent(INITIAL_MUSLIN_PROJECT.scenes.slice(0, 2));
  assert.ok(srt.includes('00:00:00,000 --> 00:00:03,600'));
  assert.ok(srt.includes('রাত তখন মধ্যপ্রহর ছাড়িয়ে গেছে।'));
});
