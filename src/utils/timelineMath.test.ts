import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveActiveScene,
  computeKenBurnsTransform,
  formatTimecode,
  getMappedDuration,
  getCanvasDimensions,
} from './timelineMath';
import { INITIAL_MUSLIN_PROJECT } from '../data/muslinProject';

test('resolveActiveScene identifies exact scene and transition state', () => {
  const scenes = INITIAL_MUSLIN_PROJECT.scenes;
  const f1 = resolveActiveScene(scenes, 0.2);
  assert.equal(f1.current?.index, 1);
  assert.equal(f1.previous, null);
  assert.equal(f1.inTransition, false);

  const f10 = resolveActiveScene(scenes, 27.5);
  assert.equal(f10.current?.index, 10);
  assert.equal(f10.previous?.index, 9);
  assert.equal(f10.inTransition, false);
  assert.ok(f10.sceneProgress > 0.3 && f10.sceneProgress < 0.6);

  // Immediately after Scene 10 starts, transition should be active
  const f10Trans = resolveActiveScene(scenes, 26.65);
  assert.equal(f10Trans.current?.index, 10);
  assert.equal(f10Trans.inTransition, true);
  assert.ok(f10Trans.transitionProgress > 0 && f10Trans.transitionProgress < 1);
});

test('computeKenBurnsTransform always maintains overscan >= 1.01', () => {
  const presets = [
    'zoom-in',
    'zoom-out',
    'pan-left',
    'pan-right',
    'zoom-pan-right',
    'dramatic-push',
    'static',
  ] as const;

  for (const preset of presets) {
    const start = computeKenBurnsTransform(preset, 0.16, 0);
    const end = computeKenBurnsTransform(preset, 0.16, 1);
    assert.ok(start.scale >= 1.01, `${preset} start scale too small`);
    assert.ok(end.scale >= 1.01, `${preset} end scale too small`);
  }

  const ziStart = computeKenBurnsTransform('zoom-in', 0.15, 0);
  const ziEnd = computeKenBurnsTransform('zoom-in', 0.15, 1);
  assert.ok(ziEnd.scale > ziStart.scale);

  const zoStart = computeKenBurnsTransform('zoom-out', 0.15, 0);
  const zoEnd = computeKenBurnsTransform('zoom-out', 0.15, 1);
  assert.ok(zoStart.scale > zoEnd.scale);
});

test('formatTimecode and dimensions work across aspect ratios', () => {
  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(58.64), '00:58.6');
  assert.equal(formatTimecode(196.53), '03:16.5');
  assert.equal(getMappedDuration(INITIAL_MUSLIN_PROJECT.scenes), 58.6);
  assert.deepEqual(getCanvasDimensions('16:9', '1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(getCanvasDimensions('9:16', '720p'), { width: 720, height: 1280 });
});
