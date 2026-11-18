import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { adopt, advance, HOUR, type State } from '../src/pet.js';
import { portrait } from '../src/portrait.js';
import { appearanceSchema } from '../src/appearance.js';
import { activity } from '../src/activities.js';

const state: State = { version: 1, pet: null };
adopt(state, 'Mochi', 'cat', Date.now());
if (!state.pet) throw new Error('Demo adoption failed.');
await mkdir('docs', { recursive: true });
await writeFile(join('docs', 'mochi.png'), await portrait(state.pet));
const hybrid: State = { version: 1, pet: null };
adopt(hybrid, 'Pip', 'dragon-axolotl', Date.now(), appearanceSchema.parse({
  shapes: [
    { type: 'polygon', points: [{ x: 190, y: 240 }, { x: 300, y: 290 }, { x: 273, y: 221 }, { x: 249, y: 254 }, { x: 205, y: 195 }], fill: '#94c6b5' },
    { type: 'polygon', points: [{ x: 110, y: 170 }, { x: 15, y: 95 }, { x: 30, y: 215 }, { x: 66, y: 195 }, { x: 105, y: 245 }], fill: '#edc984' },
    { type: 'polygon', points: [{ x: 210, y: 170 }, { x: 305, y: 95 }, { x: 290, y: 215 }, { x: 254, y: 195 }, { x: 215, y: 245 }], fill: '#edc984' },
    { type: 'ellipse', cx: 160, cy: 225, rx: 65, ry: 68, fill: '#94c6b5' },
    { type: 'ellipse', cx: 160, cy: 235, rx: 38, ry: 47, fill: '#d9e8c1' },
    { type: 'polygon', points: [{ x: 104, y: 121 }, { x: 47, y: 76 }, { x: 65, y: 125 }, { x: 32, y: 139 }, { x: 78, y: 153 }, { x: 53, y: 179 }, { x: 109, y: 169 }], fill: '#d5a4be' },
    { type: 'polygon', points: [{ x: 216, y: 121 }, { x: 273, y: 76 }, { x: 255, y: 125 }, { x: 288, y: 139 }, { x: 242, y: 153 }, { x: 267, y: 179 }, { x: 211, y: 169 }], fill: '#d5a4be' },
    { type: 'polygon', points: [{ x: 119, y: 99 }, { x: 121, y: 31 }, { x: 151, y: 88 }], fill: '#edc984' },
    { type: 'polygon', points: [{ x: 169, y: 88 }, { x: 199, y: 31 }, { x: 201, y: 99 }], fill: '#edc984' },
    { type: 'ellipse', cx: 160, cy: 139, rx: 79, ry: 68, fill: '#a9d8c6' },
    { type: 'ellipse', cx: 123, cy: 284, rx: 26, ry: 13, fill: '#94c6b5' },
    { type: 'ellipse', cx: 197, cy: 284, rx: 26, ry: 13, fill: '#94c6b5' },
  ],
}));
if (!hybrid.pet) throw new Error('Demo hybrid adoption failed.');
activity(hybrid.pet, { kind: 'adventure', destination: 'garden' }, hybrid.pet.updatedAt);
activity(hybrid.pet, { kind: 'learn_trick', trick: 'wave' }, hybrid.pet.updatedAt);
activity(hybrid.pet, { kind: 'perform_trick', trick: 'wave' }, hybrid.pet.updatedAt);
await writeFile(join('docs', 'pip.png'), await portrait(hybrid.pet));
const patient = structuredClone(hybrid.pet);
advance(patient, patient.updatedAt + 72 * HOUR);
await writeFile(join('docs', 'critical.png'), await portrait(patient));
console.log('Created healthy/progression/critical example cards in docs without touching your real pet.');
