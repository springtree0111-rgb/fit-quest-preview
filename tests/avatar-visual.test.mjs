import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseAsset, baseKeys, applyBase, defaultFixed, restoreBase } from '../js/avatar-base.mjs';
import { cropFrame, saveVisual, validPlacement, writableVisuals } from '../js/avatar-visual.mjs';
import { emptyStudio, validStudio } from '../js/avatar-model.mjs';
import { clearUnused } from '../js/avatar-store.mjs';

const image = value => ({ bytes: Uint8Array.of(value), mime: 'image/png', width: 224, height: 745 });

test('個別差し替えは元の資料と基準画像を保持する', () => {
  const studio = emptyStudio('2026-12-02');
  applyBase(studio, { id: 'dummy', version: '1.0.0', fixed: defaultFixed,
    assets: Object.fromEntries(baseKeys.map(key => [key, image(1)])) }, studio.date);
  const source = studio.base.assets.front;
  saveVisual(studio, 'front', image(2), 'individual-front');
  assert.equal(baseAsset(studio, 'front'), 'individual-front');
  assert.equal(studio.base.assets.front, source);
  assert.deepEqual(studio.assets[source], image(1));
  assert.ok(validStudio(studio));
  assert.ok(Object.hasOwn(clearUnused(studio).assets, source));
  assert.ok(Object.hasOwn(restoreBase(studio, { ...studio, visuals: undefined }).visuals.slots, 'front'));
});

test('切り出しは元画像内、画角は既定範囲に限り保存する', () => {
  assert.deepEqual(cropFrame(-3, 1000, 30, 12, 40, 50), { x: 0, y: 38, w: 30, h: 12 });
  assert.ok(validPlacement({ zoom: 160, x: -35, y: 20, framing: 'upper' }));
  assert.equal(validPlacement({ zoom: 161, x: 0, y: 0, framing: 'full' }), false);
  const studio = emptyStudio('2026-12-02');
  writableVisuals(studio).slots.front = 'missing';
  assert.equal(validStudio(studio), false);
});
