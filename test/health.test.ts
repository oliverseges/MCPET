import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';
import { adopt, advance, care, HOUR, petSchema, vet, visit, type State } from '../src/pet.js';
import { PetStore } from '../src/store.js';
import { startServer } from '../src/server.js';

function makePet() {
  const state: State = { version: 2, pet: null };
  adopt(state, 'Nova', 'moon fox-dragon', HOUR, undefined, 'dramatic');
  assert.ok(state.pet);
  return state.pet;
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-7, `${a} should equal ${b}`);

test('starvation integrates only elapsed time after maximum hunger, independent of chunks or repeated checks', () => {
  const once = makePet();
  once.hunger = 99;
  const chunks = structuredClone(once);
  advance(once, 3 * HOUR);
  for (let step = 1; step <= 20; step++) advance(chunks, HOUR + step * HOUR / 10);
  near(once.health, 90);
  near(chunks.health, once.health);
  advance(chunks, 3 * HOUR);
  near(chunks.health, 90);
  care(chunks, 'feed', 3 * HOUR);
  advance(chunks, 4 * HOUR);
  near(chunks.health, 90);
});

test('collapse stops at the exact event, freezes safely, and explicit vet rescue preserves the companion', () => {
  const once = makePet();
  const chunks = structuredClone(once);
  advance(once, 60 * HOUR);
  for (let step = 1; step <= 236; step++) advance(chunks, HOUR + step * HOUR / 4);
  assert.equal(once.status, 'critical');
  assert.equal(once.health, 0);
  assert.equal(chunks.status, 'critical');
  for (const key of ['hunger', 'happiness', 'love', 'cleanliness', 'energy', 'neglectedHours'] as const) near(chunks[key], once[key]);
  const collapse = once.diary.find(entry => entry.text.startsWith('Collapsed'));
  assert.equal(collapse?.at, Math.round(HOUR + (25 + 100 / 6) * HOUR));
  assert.equal(chunks.diary.find(entry => entry.text.startsWith('Collapsed'))?.at, collapse?.at);
  advance(once, 1000 * HOUR);
  assert.equal(once.diary.filter(entry => entry.text.startsWith('Collapsed')).length, 1);
  assert.throws(() => care(once, 'feed', 1000 * HOUR), /vet_pet/);
  const identity = { name: once.name, species: once.species, adoptedAt: once.adoptedAt };
  vet(once, 1000 * HOUR);
  assert.equal(once.health, 60);
  assert.equal(once.status, 'home');
  assert.equal(once.hunger, 35);
  assert.ok(once.achievements.includes('rescued'));
  assert.deepEqual({ name: once.name, species: once.species, adoptedAt: once.adoptedAt }, identity);
  assert.ok(once.diary.some(entry => entry.text.startsWith('Collapsed')));
});

test('loneliness threshold integrates across chunks and the return complaint happens once per absence', () => {
  const once = makePet();
  const chunks = structuredClone(once);
  advance(once, 17 * HOUR);
  for (let step = 1; step <= 64; step++) advance(chunks, HOUR + step * HOUR / 4);
  near(once.happiness, 47);
  near(chunks.happiness, 47);
  near(chunks.love, once.love);
  const complaint = visit(once, 17 * HOUR);
  assert.match(complaint, /16 hours.*opera/);
  assert.equal(visit(once, 17 * HOUR), '');
  near(once.happiness, 47);
  advance(once, 18 * HOUR);
  near(once.happiness, 45.5);
});

test('version-1 migration starts new health/absence clocks lazily and never migrates or ages a different slot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-migrate-'));
  const legacy = {
    name: 'Waffles', species: 'bunny', adoptedAt: HOUR, updatedAt: HOUR,
    hunger: 100, happiness: 75, love: 55, cleanliness: 80, energy: 80,
    strikes: 0, neglectedHours: 0, status: 'home', runawayAt: null,
  };
  let now = 1000 * HOUR;
  let store: PetStore | undefined;
  try {
    await writeFile(join(dir, 'pet.json'), JSON.stringify({ version: 1, pet: legacy, agents: { other: legacy } }));
    store = await PetStore.create(dir, () => now);
    const migrated = await store.transact(state => state.pet);
    assert.ok(migrated.value);
    assert.equal(migrated.value.name, 'Waffles');
    assert.equal(migrated.value.adoptedAt, HOUR);
    assert.equal(migrated.value.health, 100);
    assert.notEqual(migrated.value.status, 'critical');
    assert.equal(migrated.value.healthStartedAt, now);
    assert.equal(migrated.value.lastVisitedAt, now);
    const raw = JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8'));
    assert.equal(raw.version, 2);
    assert.deepEqual(raw.agents.other, legacy);
    now += HOUR;
    const other = await store.transact(state => state.pet, 'other');
    assert.equal(other.value?.health, 100);
    assert.equal(other.value?.healthStartedAt, now);
  } finally {
    await store?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('HTTP visits exclude discovery/errors/metadata, show absence and critical cards, and rescue only the target slot', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-visits-'));
  const alpha = makePet();
  const beta = { ...makePet(), name: 'Orbit' };
  await writeFile(join(dir, 'pet.json'), JSON.stringify({ version: 2, pet: null, agents: { alpha, beta } }));
  let now = HOUR;
  const app = await startServer({ dataDir: dir, port: 0, clock: () => now });
  const client = new Client({ name: 'health-clock-test', version: '1.0.0' });
  const parsed = z.object({ pet: petSchema });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`)));
    const call = (name: string, args = {}) => client.callTool({ name, arguments: { agent_id: 'alpha', ...args } });
    now += 16 * HOUR;
    await client.listTools();
    assert.equal(JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8')).agents.alpha.updatedAt, HOUR);
    assert.equal((await call('pet_activity', { activity: { kind: 'perform_trick', trick: 'wave' } })).isError, true);
    assert.equal((await call('pet_activity', { activity: { kind: 'journal' } })).isError, false);
    assert.equal((await call('pet_activity', { activity: { kind: 'buy_item', item: 'treat' } })).isError, false);
    await call('set_pet_appearance', { appearance: { shapes: [{ type: 'ellipse', cx: 160, cy: 150, rx: 100, ry: 100 }] } });
    const beforeVisit = JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8'));
    assert.equal(beforeVisit.agents.alpha.lastVisitedAt, HOUR);
    assert.deepEqual(beforeVisit.agents.beta, beta);
    const returned = await call('get_pet');
    assert.match(JSON.stringify(returned.content), /16 hours.*opera/);
    assert.equal(parsed.parse(returned.structuredContent).pet.lastVisitedAt, now);
    assert.ok(returned.content.some(block => block.type === 'image'));
    const again = await call('get_pet');
    assert.doesNotMatch(JSON.stringify(again.content), /16 hours without a visit/);
    now += HOUR;
    await call('cuddle_pet');
    assert.equal(JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8')).agents.alpha.lastVisitedAt, now);
    now += 30 * HOUR;
    const collapsed = await call('get_pet');
    const patient = parsed.parse(collapsed.structuredContent).pet;
    assert.equal(patient.status, 'critical');
    assert.equal(patient.health, 0);
    assert.ok(collapsed.content.some(block => block.type === 'text' && block.text.includes('Health') && block.text.includes('needs a vet')));
    assert.ok(collapsed.content.some(block => block.type === 'image'));
    now += HOUR;
    assert.equal((await call('feed_pet')).isError, true);
    assert.equal(JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8')).agents.alpha.lastVisitedAt, now - HOUR);
    const rescued = parsed.parse((await call('vet_pet')).structuredContent).pet;
    assert.equal(rescued.status, 'home');
    assert.equal(rescued.health, 60);
    assert.equal(rescued.name, alpha.name);
    assert.equal(rescued.adoptedAt, alpha.adoptedAt);
    assert.ok(rescued.diary.some(entry => entry.text.startsWith('Collapsed')));
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8')).agents.beta, beta);
  } finally {
    await client.close();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
