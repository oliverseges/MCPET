import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adopt, advance, care, HOUR, type State } from '../src/pet.js';
import { PetStore } from '../src/store.js';

const makePet = () => {
  const state: State = { version: 1, pet: null };
  adopt(state, 'Mochi', 'cat', HOUR);
  assert.ok(state.pet);
  return state.pet;
};

test('care changes the relevant meters and enforces hunger and fatigue limits', () => {
  const pet = makePet();
  care(pet, 'feed', HOUR);
  assert.equal(pet.hunger, 0);
  assert.throws(() => care(pet, 'feed', HOUR), /full/);
  pet.energy = 0;
  assert.throws(() => care(pet, 'play', HOUR), /tired/);
  care(pet, 'rest', HOUR);
  care(pet, 'play', HOUR);
  assert.equal(pet.energy, 15);
  pet.cleanliness = 0;
  care(pet, 'groom', HOUR);
  assert.equal(pet.cleanliness, 35);
  const before = pet.love;
  care(pet, 'cuddle', HOUR);
  assert.ok(pet.love > before);
});

test('elapsed neglect is independent of polling, and offline time counts', () => {
  const once = makePet();
  const polled = makePet();
  for (const pet of [once, polled]) {
    pet.hunger = 0;
    pet.happiness = 5;
  }
  advance(once, 73 * HOUR);
  for (let hour = 2; hour <= 73; hour++) advance(polled, hour * HOUR);
  assert.equal(once.status, 'runaway');
  assert.equal(polled.status, 'runaway');
  assert.equal(once.runawayAt, polled.runawayAt);
  assert.equal(once.runawayAt, HOUR + 48 * HOUR);
  assert.ok(Math.abs(once.love - polled.love) < 0.000001);
});

test('mistreatment causes a safe runaway, care cannot bypass it, apology has a cooldown', () => {
  const pet = makePet();
  for (let i = 0; i < 3; i++) care(pet, 'mistreat', HOUR);
  assert.equal(pet.status, 'runaway');
  assert.throws(() => care(pet, 'feed', HOUR), /sanctuary/);
  assert.throws(() => care(pet, 'apologize', HOUR), /needs space/);
  care(pet, 'apologize', 2 * HOUR);
  assert.equal(pet.status, 'home');
  assert.equal(pet.strikes, 0);
  assert.equal(pet.love, 30);
});

test('care clears critical neglect only when every critical need is addressed', () => {
  const pet = makePet();
  pet.hunger = 95;
  pet.happiness = 5;
  pet.neglectedHours = 20;
  care(pet, 'groom', HOUR);
  assert.equal(pet.neglectedHours, 20);
  care(pet, 'feed', HOUR);
  assert.equal(pet.neglectedHours, 0);
});

test('serial durable transactions survive restart and reject a second process owner', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-store-'));
  let store: PetStore | undefined;
  try {
    store = await PetStore.create(dir, () => HOUR);
    await assert.rejects(PetStore.create(dir), /lock/i);
    await store.transact((state, now) => adopt(state, 'Mochi', 'bunny', now));
    await Promise.all(Array.from({ length: 10 }, () => store!.transact(state => {
      assert.ok(state.pet);
      state.pet.hunger++;
    })));
    await store.close();
    store = await PetStore.create(dir, () => HOUR);
    const saved = await store.transact(state => state.pet?.hunger);
    assert.equal(saved.value, 35);
    await assert.rejects(store.transact(state => { state.pet!.hunger = 999; }));
    assert.equal((await store.transact(state => state.pet?.hunger)).value, 35);
    const disk: unknown = JSON.parse(await readFile(join(dir, 'pet.json'), 'utf8'));
    assert.ok(disk);
  } finally {
    await store?.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('corrupt data is rejected without replacing the file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-corrupt-'));
  try {
    await writeFile(join(dir, 'pet.json'), '{broken');
    await assert.rejects(PetStore.create(dir), /not overwritten/);
    assert.equal(await readFile(join(dir, 'pet.json'), 'utf8'), '{broken');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
