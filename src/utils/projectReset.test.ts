import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectRevokableBlobUrls,
  createBlankProject,
  DEFAULT_PROJECT_TITLE,
  sanitizeFilenameSlug,
} from './projectReset';

test('createBlankProject returns an empty topic-agnostic project', () => {
  const blank = createBlankProject();
  assert.equal(blank.title, DEFAULT_PROJECT_TITLE);
  assert.equal(blank.scenes.length, 0);
  assert.equal(blank.voiceParts.length, 0);
  assert.equal(blank.audioUrl, null);
  assert.equal(blank.audioDuration, 0);
  assert.equal(blank.aspectRatio, '16:9');
  assert.equal(blank.atmosphere.colorGrade, 'original');
});

test('createBlankProject preserves custom title and aspect ratio', () => {
  const custom = createBlankProject('  Space History Ep 2  ', '9:16');
  assert.equal(custom.title, 'Space History Ep 2');
  assert.equal(custom.aspectRatio, '9:16');
});

test('collectRevokableBlobUrls returns only unique blob: URLs', () => {
  const project = createBlankProject('Test');
  project.audioUrl = 'blob:http://localhost/audio-1';
  project.voiceParts = [
    {
      id: 'vp1',
      name: '1.wav',
      url: 'blob:http://localhost/audio-1',
      duration: 10,
      startOffset: 0,
      endOffset: 10,
      peaks: [],
      pauseMidpoints: [],
      status: 'ready',
    },
    {
      id: 'vp2',
      name: '2.wav',
      url: '/assets/static.wav',
      duration: 10,
      startOffset: 10,
      endOffset: 20,
      peaks: [],
      pauseMidpoints: [],
      status: 'ready',
    },
  ];
  project.scenes = [
    {
      id: 's1',
      index: 1,
      text: 'Hello',
      imageUrl: 'blob:http://localhost/img-1',
      imageName: '001.jpg',
      startTime: 0,
      endTime: 3,
      motion: 'zoom-in',
      motionIntensity: 0.14,
      transition: 'crossfade',
      transitionDuration: 0.5,
      accentGlow: false,
    },
  ];

  const revokable = collectRevokableBlobUrls(project);
  assert.deepEqual(revokable.sort(), [
    'blob:http://localhost/audio-1',
    'blob:http://localhost/img-1',
  ]);
});

test('sanitizeFilenameSlug produces clean ASCII slugs with fallback', () => {
  assert.equal(sanitizeFilenameSlug('History Episode #2!'), 'history-episode-2');
  assert.equal(sanitizeFilenameSlug('নতুন ভিডিও প্রজেক্ট'), 'chitracut-video');
});
