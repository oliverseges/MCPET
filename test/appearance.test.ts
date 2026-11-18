import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { appearanceSchema } from '../src/appearance.js';
import { adopt, HOUR, type State } from '../src/pet.js';
import { portrait } from '../src/portrait.js';
import { PetStore } from '../src/store.js';

test('agent shape template renders all primitives at the documented canvas coordinates', async () => {
  const appearance = appearanceSchema.parse({
    shapes: [
      { type: 'rect', x: 0, y: 0, width: 320, height: 320, fill: '#112233' },
      { type: 'ellipse', cx: 160, cy: 120, rx: 50, ry: 50, fill: '#0000ff' },
      { type: 'polygon', points: [{ x: 10, y: 10 }, { x: 50, y: 10 }, { x: 10, y: 50 }], fill: '#00ff00' },
      { type: 'line', x1: 110, y1: 200, x2: 220, y2: 200, stroke: '#ff0000', strokeWidth: 6 },
    ],
    face: { visible: false },
  });
  const state: State = { version: 1, pet: null };
  adopt(state, 'Nova', 'bioluminescent space jellyfish', HOUR, appearance);
  assert.ok(state.pet);
  const { data, info } = await sharp(await portrait(state.pet)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => Array.from(data.subarray(((y + 70) * info.width + x + 36) * 3, ((y + 70) * info.width + x + 36) * 3 + 3));
  assert.deepEqual(pixel(20, 20), [0, 255, 0]);
  assert.deepEqual(pixel(160, 120), [0, 0, 255]);
  assert.deepEqual(pixel(180, 200), [255, 0, 0]);
  assert.deepEqual(pixel(300, 300), [17, 34, 51]);
});

test('portrait templates reject external content, raw SVG, excessive shapes, and out-of-bounds inputs', () => {
  const rect = { type: 'rect', x: 0, y: 0, width: 100, height: 100, fill: '#aabbcc' };
  for (const shape of [
    { ...rect, fill: 'url(https://example.com/a.svg)' },
    { ...rect, fill: '#aabbcc" onload="bad' },
    { ...rect, x: -1 },
    { ...rect, width: Infinity },
    { ...rect, svg: '<image href="file:///secret"/>' },
    { type: 'image', url: 'https://example.com/a.png' },
  ]) {
    assert.equal(appearanceSchema.safeParse({ shapes: [shape] }).success, false);
  }
  assert.equal(appearanceSchema.safeParse({ shapes: Array(65).fill(rect) }).success, false);
});

test('legacy saves without appearance remain usable and unknown animals have a usable generic portrait', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-legacy-'));
  let store: PetStore | undefined;
  try {
    const legacy: State = { version: 1, pet: null };
    adopt(legacy, 'Waffles', 'bunny', HOUR);
    await writeFile(join(dir, 'pet.json'), JSON.stringify(legacy));
    store = await PetStore.create(dir, () => HOUR);
    const { state } = await store.transact(state => state.pet);
    assert.deepEqual(state.pet, legacy.pet);
    assert.equal(state.version, 2);
    assert.ok(state.pet);
    assert.equal((await sharp(await portrait(state.pet)).metadata()).format, 'png');
    state.pet.species = 'starfish & <moon-moth>';
    assert.equal((await sharp(await portrait(state.pet)).metadata()).format, 'png');
  } finally {
    await store?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
