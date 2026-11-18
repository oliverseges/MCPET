import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activity, activitySchema } from '../src/activities.js';
import { adopt, care, HOUR, level, type State } from '../src/pet.js';

test('adventures, supplies, tricks, bounded rewards, achievements and diary form a persistent progression loop', () => {
  const state: State = { version: 2, pet: null };
  adopt(state, 'Pip', 'jellyfish-dragon', HOUR, undefined, 'sassy');
  assert.ok(state.pet);
  const pet = state.pet;
  activity(pet, { kind: 'adventure', destination: 'garden' }, HOUR);
  assert.equal(pet.xp, 15);
  assert.equal(pet.coins, 9);
  assert.equal(pet.inventory.treat, 3);
  const almostCapped = structuredClone(pet);
  almostCapped.adventureAt = null;
  almostCapped.xp = 949;
  almostCapped.coins = 98;
  assert.match(activity(almostCapped, { kind: 'adventure', destination: 'garden' }, HOUR), /\+1 XP, \+1 coins/);
  assert.equal(almostCapped.xp, 950);
  assert.equal(almostCapped.coins, 99);
  const afterAdventure = structuredClone(pet);
  assert.throws(() => activity(pet, { kind: 'adventure', destination: 'stargaze' }, HOUR), /120 minutes/);
  assert.deepEqual(pet, afterAdventure);
  activity(pet, { kind: 'buy_item', item: 'treat' }, HOUR);
  activity(pet, { kind: 'use_item', item: 'treat' }, HOUR);
  assert.equal(pet.hunger, 20);
  assert.equal(pet.inventory.treat, 3);
  assert.throws(() => activity(pet, { kind: 'perform_trick', trick: 'wave' }, HOUR), /not learned/);
  activity(pet, { kind: 'learn_trick', trick: 'wave' }, HOUR);
  activity(pet, { kind: 'perform_trick', trick: 'wave' }, HOUR);
  assert.throws(() => activity(pet, { kind: 'perform_trick', trick: 'wave' }, HOUR), /10 minutes/);
  assert.throws(() => activity(pet, { kind: 'learn_trick', trick: 'spin' }, HOUR), /30 minutes/);
  activity(pet, { kind: 'learn_trick', trick: 'spin' }, 1.5 * HOUR);
  activity(pet, { kind: 'learn_trick', trick: 'bow' }, 2 * HOUR);
  care(pet, 'cuddle', 2 * HOUR);
  assert.equal(level(pet), 2);
  const xp = pet.xp;
  const coins = pet.coins;
  for (let i = 0; i < 30; i++) care(pet, 'cuddle', 2 * HOUR);
  assert.equal(pet.xp, xp);
  assert.equal(pet.coins, coins);
  assert.equal(pet.diary.length, 20);
  assert.ok(pet.achievements.includes('trailblazer'));
  assert.ok(pet.achievements.includes('trickster'));
  assert.ok(pet.achievements.includes('best_friends'));
  assert.deepEqual(pet.tricks, ['wave', 'spin', 'bow']);
  activity(pet, { kind: 'buy_item', item: 'treat' }, 2 * HOUR);
  activity(pet, { kind: 'buy_item', item: 'treat' }, 2 * HOUR);
  assert.throws(() => activity(pet, { kind: 'buy_item', item: 'treat' }, 2 * HOUR), /full/);
  assert.match(activity(pet, { kind: 'journal' }, 2 * HOUR), /diary.*20\/20/);
  pet.energy = 0;
  assert.throws(() => activity(pet, { kind: 'adventure', destination: 'treasure_hunt' }, 3 * HOUR), /energy/);
  pet.coins = 0;
  assert.throws(() => activity(pet, { kind: 'buy_item', item: 'toy' }, 3 * HOUR), /4 coins/);
  pet.inventory.toy = 0;
  assert.throws(() => activity(pet, { kind: 'use_item', item: 'toy' }, 3 * HOUR), /No toy/);
});

test('activity schemas reject unknown, missing and irrelevant arguments instead of silently choosing defaults', () => {
  for (const input of [
    { kind: 'adventure' }, { kind: 'adventure', destination: 'internet' },
    { kind: 'learn_trick', trick: 'fly' }, { kind: 'use_item', item: 'mystery' },
    { kind: 'journal', destination: 'garden' }, { kind: 'buy_item', item: 'toy', quantity: 100 },
  ]) {
    assert.equal(activitySchema.safeParse(input).success, false);
  }
});
