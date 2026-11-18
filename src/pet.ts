import { z } from 'zod';
import { appearanceSchema, type Appearance } from './appearance.js';

export const speciesSchema = z.string().trim().min(1).max(80)
  .regex(/^[^\u0000-\u001f\u007f]+$/u, 'Use a single-line creature description.')
  .describe('Any real animal, imaginary creature, or hybrid, for example axolotl, cloud dragon, or owl-cat with butterfly wings. Not limited to presets.');
export const nameSchema = z.string().trim().min(1).max(24)
  .regex(/^[\p{L}\p{N} '-]+$/u, 'Use letters, numbers, spaces, apostrophes, or hyphens.');
export const agentIdSchema = z.string().min(1).max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use 1-64 lowercase letters, digits, hyphens, or underscores, starting with a letter or digit.')
  .describe('Stable pet slot unique to this agent/conversation. Choose once and reuse on EVERY tool call and after reconnecting. Not an HTTP session ID. Omission uses the shared legacy default slot; use distinct IDs for independent pets.');
const meter = z.number().finite().min(0).max(100);
const timestamp = z.number().finite().nonnegative();
export const personalitySchema = z.enum(['curious', 'sassy', 'gentle', 'dramatic']);
export const trickSchema = z.enum(['wave', 'spin', 'bow']);
const achievementSchema = z.enum(['first_meal', 'best_friends', 'trailblazer', 'trickster', 'rescued']);
const legacyPetSchema = z.object({
  name: nameSchema,
  species: speciesSchema,
  appearance: appearanceSchema.optional(),
  adoptedAt: z.number().finite().nonnegative(),
  updatedAt: z.number().finite().nonnegative(),
  hunger: meter,
  happiness: meter,
  love: meter,
  cleanliness: meter,
  energy: meter,
  strikes: z.number().int().min(0).max(3),
  neglectedHours: z.number().finite().nonnegative(),
  status: z.enum(['home', 'runaway']),
  runawayAt: z.number().finite().nonnegative().nullable(),
}).strict();
export const petSchema = legacyPetSchema.extend({
  status: z.enum(['home', 'runaway', 'critical']),
  health: meter,
  healthStartedAt: timestamp,
  lastVisitedAt: timestamp,
  lastAbsenceHours: z.number().finite().nonnegative(),
  personality: personalitySchema,
  xp: z.number().int().min(0).max(950),
  coins: z.number().int().min(0).max(99),
  inventory: z.object({ treat: z.number().int().min(0).max(5), toy: z.number().int().min(0).max(3) }).strict(),
  tricks: z.array(trickSchema).max(3),
  achievements: z.array(achievementSchema).max(5),
  diary: z.array(z.object({ at: timestamp, text: z.string().max(240) }).strict()).max(20),
  rewardAt: timestamp.nullable(),
  adventureAt: timestamp.nullable(),
  trainingAt: timestamp.nullable(),
  performanceAt: timestamp.nullable(),
}).strict().refine(pet => (pet.health === 0) === (pet.status === 'critical'), {
  message: 'Health zero requires critical state, and critical state requires health zero.',
});
export const stateSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  pet: petSchema.nullable(),
  agents: z.record(agentIdSchema, petSchema).optional(),
}).strict();
export const savedStateSchema = stateSchema.extend({
  pet: z.union([petSchema, legacyPetSchema]).nullable(),
  agents: z.record(agentIdSchema, z.union([petSchema, legacyPetSchema])).optional(),
});
export type Pet = z.infer<typeof petSchema>;
export type State = z.infer<typeof stateSchema>;
export type Species = z.infer<typeof speciesSchema>;
export type Action = 'feed' | 'play' | 'groom' | 'cuddle' | 'rest' | 'mistreat' | 'apologize';
export class PetError extends Error {}
export const HOUR = 3_600_000;
export const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function migratePet(pet: z.infer<typeof petSchema> | z.infer<typeof legacyPetSchema>, now: number): Pet {
  if ('health' in pet) return pet;
  return {
    ...pet, health: 100, healthStartedAt: now, lastVisitedAt: now, lastAbsenceHours: 0,
    personality: 'curious', xp: 0, coins: 6, inventory: { treat: 2, toy: 1 },
    tricks: [], achievements: [], diary: [{ at: now, text: 'A new chapter: health, hobbies, and a fresh visit clock. Previous life preserved.' }],
    rewardAt: null, adventureAt: null, trainingAt: null, performanceAt: null,
  };
}

export function recordEvent(pet: Pet, now: number, text: string) {
  pet.diary.push({ at: now, text: text.slice(0, 240) });
  pet.diary = pet.diary.slice(-20);
}

export function achievement(pet: Pet, badge: z.infer<typeof achievementSchema>) {
  if (!pet.achievements.includes(badge)) pet.achievements.push(badge);
}

export const level = (pet: Pet) => 1 + Math.floor(pet.xp / 50);
export function award(pet: Pet, xp: number, coins = 0) {
  const before = { xp: pet.xp, coins: pet.coins };
  pet.xp = Math.min(950, pet.xp + xp);
  pet.coins = Math.min(99, pet.coins + coins);
  if (pet.love >= 90) achievement(pet, 'best_friends');
  return { xp: pet.xp - before.xp, coins: pet.coins - before.coins };
}

export function visit(pet: Pet, now: number): string {
  const hours = Math.max(0, (now - pet.lastVisitedAt) / HOUR);
  pet.lastAbsenceHours = hours;
  pet.lastVisitedAt = Math.max(pet.lastVisitedAt, now);
  if (hours < 8) return '';
  const complaints = {
    curious: 'I counted the ceiling dots while you were gone. There are still the same number.',
    sassy: 'Oh, you remember I exist? The furniture and I have become quite close.',
    gentle: 'I missed our little visits. Please stay for a moment.',
    dramatic: 'An entire age! I wrote a three-act opera about the empty doorway.',
  };
  const message = `${pet.name} (${Math.floor(hours)} hours without a visit): ${complaints[pet.personality]}`;
  recordEvent(pet, now, message);
  return message;
}

export function adopt(state: State, name: string, species: Species, now: number, appearance?: Appearance, personality: Pet['personality'] = 'curious'): string {
  if (state.pet) throw new PetError('This agent slot already has a pet. Care for it, apologize if it ran away, or explicitly release it before adopting again.');
  state.pet = migratePet({
    name: nameSchema.parse(name), species: speciesSchema.parse(species),
    ...(appearance ? { appearance: appearanceSchema.parse(appearance) } : {}),
    adoptedAt: now, updatedAt: now,
    hunger: 25, happiness: 75, love: 55, cleanliness: 80, energy: 80,
    strikes: 0, neglectedHours: 0, status: 'home', runawayAt: null,
  }, now);
  state.pet.personality = personality;
  state.pet.diary = [{ at: now, text: `Adopted ${name}, a ${species}. One small beginning, many possible adventures.`.slice(0, 240) }];
  return `${name} unpacked one sock and an unreasonable amount of confidence. You are family now.`;
}

function runAway(pet: Pet, now: number) {
  pet.status = 'runaway';
  pet.runawayAt = Math.round(now);
}

export function advance(pet: Pet, now: number): void {
  const hours = Math.max(0, (now - pet.updatedAt) / HOUR);
  if (pet.status !== 'home') {
    pet.updatedAt = Math.max(now, pet.updatedAt);
    return;
  }
  const lonelyAfter = Math.max(0, 8 - (pet.updatedAt - pet.lastVisitedAt) / HOUR);
  const happyGap = Math.max(0, pet.happiness - 10);
  const happyCriticalAfter = happyGap <= 1.5 * lonelyAfter
    ? happyGap / 1.5 : lonelyAfter + (happyGap - 1.5 * lonelyAfter) / 2;
  // Integrate threshold crossings up to the earliest collapse or sanctuary event.
  const criticalAfter = Math.max(0, Math.min(
    (90 - pet.hunger) / 3,
    happyCriticalAfter,
    (pet.cleanliness - 5) / 1,
  ));
  const priorNeglect = pet.neglectedHours;
  const escapeAfter = criticalAfter + Math.max(0, 48 - priorNeglect);
  const starvingAfter = Math.max(0, (100 - pet.hunger) / 3, (pet.healthStartedAt - pet.updatedAt) / HOUR);
  const collapseAfter = starvingAfter + pet.health / 6;
  const elapsedAtHome = Math.min(hours, escapeAfter, collapseAfter);
  const lonelyHours = Math.max(0, elapsedAtHome - lonelyAfter);
  pet.neglectedHours = Math.min(48, priorNeglect + Math.max(0, elapsedAtHome - criticalAfter));
  pet.health = clamp(pet.health - Math.max(0, elapsedAtHome - starvingAfter) * 6);
  pet.hunger = clamp(pet.hunger + elapsedAtHome * 3);
  pet.happiness = clamp(pet.happiness - elapsedAtHome * 1.5 - lonelyHours * 0.5);
  pet.cleanliness = clamp(pet.cleanliness - elapsedAtHome);
  pet.love = clamp(pet.love - elapsedAtHome * 0.3 - lonelyHours * 0.2);
  pet.energy = clamp(pet.energy + elapsedAtHome * 4);
  if (hours >= collapseAfter && collapseAfter <= escapeAfter) {
    pet.health = 0;
    pet.status = 'critical';
    recordEvent(pet, Math.round(pet.updatedAt + collapseAfter * HOUR), 'Collapsed from prolonged starvation. Needs vet_pet; identity and memories are safe.');
  } else if (hours >= escapeAfter) {
    runAway(pet, pet.updatedAt + escapeAfter * HOUR);
    recordEvent(pet, pet.runawayAt!, 'Moved to the safe sanctuary after prolonged critical neglect.');
  }
  pet.updatedAt = Math.max(now, pet.updatedAt);
}

export function care(pet: Pet, action: Action, now: number): string {
  if (pet.status === 'critical') throw new PetError(`${pet.name} has collapsed and needs vet_pet. Ordinary care cannot replace a rescue.`);
  if (pet.status === 'runaway') {
    if (action !== 'apologize') throw new PetError(`${pet.name} is safe at the neighborhood sanctuary. Apologize to invite them home.`);
    const remaining = HOUR - (now - (pet.runawayAt ?? now));
    if (remaining > 0) throw new PetError(`${pet.name} needs space. Try apologizing again in ${Math.ceil(remaining / 60_000)} minutes.`);
    Object.assign(pet, {
      status: 'home', runawayAt: null, strikes: 0, neglectedHours: 0,
      hunger: 35, happiness: 45, love: 30, cleanliness: 70, energy: 65,
    });
    recordEvent(pet, now, 'Accepted an apology and returned home from the sanctuary.');
    return `${pet.name} accepted your apology and came home with a tiny suitcase. A fresh start, not a free pass.`;
  }
  let reaction: string;
  switch (action) {
    case 'feed':
      if (pet.hunger < 10) throw new PetError(`${pet.name} is full. Save the snack for later.`);
      pet.hunger = clamp(pet.hunger - 35);
      pet.happiness = clamp(pet.happiness + 8);
      pet.love = clamp(pet.love + 4);
      reaction = 'Dinner vanished. The bowl is being inspected for bonus dinner.';
      break;
    case 'play':
      if (pet.energy < 20) throw new PetError(`${pet.name} is too tired to play. Let them rest first.`);
      if (pet.hunger >= 85) throw new PetError(`${pet.name} is too hungry to play. Feed them first.`);
      pet.energy = clamp(pet.energy - 20);
      pet.hunger = clamp(pet.hunger + 10);
      pet.cleanliness = clamp(pet.cleanliness - 8);
      pet.happiness = clamp(pet.happiness + 22);
      pet.love = clamp(pet.love + 7);
      reaction = 'The toy has been defeated. A victory lap around your conversation follows.';
      break;
    case 'groom':
      pet.cleanliness = clamp(pet.cleanliness + 35);
      pet.happiness = clamp(pet.happiness + 8);
      pet.love = clamp(pet.love + 5);
      reaction = 'Freshly brushed. Now accepting compliments on an extremely professional fluff.';
      break;
    case 'cuddle':
      pet.love = clamp(pet.love + 12);
      pet.happiness = clamp(pet.happiness + 10);
      reaction = 'A small warm loaf has claimed your lap. Your next meeting is cancelled.';
      break;
    case 'rest':
      pet.energy = clamp(pet.energy + 35);
      reaction = 'A cozy nap restores energy. Tiny snores, enormous commitment.';
      break;
    case 'mistreat':
      pet.strikes = Math.min(3, pet.strikes + 1);
      pet.love = clamp(pet.love - 25);
      pet.happiness = clamp(pet.happiness - 30);
      if (pet.strikes >= 3) runAway(pet, now);
      reaction = pet.strikes >= 3
        ? 'Packed a tiny suitcase and left for the safe neighborhood sanctuary. Kindness is not optional.'
        : `Ears down. That was not fun. Boundary warning ${pet.strikes}/3; three incidents cause a runaway.`;
      break;
    case 'apologize':
      pet.strikes = Math.max(0, pet.strikes - 1);
      pet.love = clamp(pet.love + 3);
      reaction = 'Apology heard. Trust grows best with gentle care.';
      break;
  }
  if (pet.hunger < 90 && pet.happiness > 10 && pet.cleanliness > 5) pet.neglectedHours = 0;
  if (action === 'feed') achievement(pet, 'first_meal');
  if (['feed', 'play', 'groom', 'cuddle', 'rest'].includes(action) && (pet.rewardAt === null || now - pet.rewardAt >= HOUR / 3)) {
    award(pet, 5, 1);
    pet.rewardAt = now;
  }
  if (pet.love >= 90) achievement(pet, 'best_friends');
  recordEvent(pet, now, reaction);
  return `${pet.name}: ${reaction}`;
}

export function vet(pet: Pet, now: number): string {
  if (pet.status === 'runaway') throw new PetError('The sanctuary is caring for your pet. Apologize after an hour away to bring them home first.');
  if (pet.health >= 100) throw new PetError(`${pet.name} is healthy and does not need a vet visit.`);
  const rescued = pet.status === 'critical';
  pet.status = 'home';
  pet.health = clamp(pet.health + 60);
  pet.hunger = Math.min(35, pet.hunger);
  pet.energy = Math.max(55, pet.energy);
  pet.happiness = Math.max(40, pet.happiness);
  pet.cleanliness = Math.max(70, pet.cleanliness);
  pet.neglectedHours = 0;
  if (rescued) achievement(pet, 'rescued');
  const message = `${pet.name} ${rescued ? 'was rescued from collapse' : 'visited the vet'}: health +60, a balanced meal, and a warm recovery blanket. Same friend, same memories.`;
  recordEvent(pet, now, message);
  return message;
}

export function mood(pet: Pet): string {
  if (pet.status === 'critical') return 'Critical - needs vet';
  if (pet.status === 'runaway') return 'At the sanctuary';
  if (pet.health < 30) return 'Unwell - needs vet';
  if (pet.hunger >= 85) return 'Very hungry';
  if (pet.energy < 20) return 'Sleepy';
  if (pet.cleanliness <= 20) return 'Needs a brush';
  if (pet.happiness < 30 || pet.strikes > 0) return 'Needs kindness';
  if (pet.love >= 80) return 'Absolutely adores you';
  return 'Cozy and curious';
}

export function statusText(pet: Pet): string {
  const bar = (value: number) => `[${'#'.repeat(Math.round(value / 10)).padEnd(10, '-')}] ${Math.round(value)}/100`;
  return [
    `${pet.name} the ${pet.species} | ${mood(pet)}`,
    `Health      ${bar(pet.health)}`,
    `Hunger      ${bar(pet.hunger)} (lower is better)`,
    `Happiness   ${bar(pet.happiness)}`,
    `Love        ${bar(pet.love)}`,
    `Cleanliness ${bar(pet.cleanliness)}`,
    `Energy      ${bar(pet.energy)}`,
    `Boundary warnings: ${pet.strikes}/3 | Critical neglect: ${pet.neglectedHours.toFixed(1)}/48 hours`,
    `${pet.personality} | Age ${Math.max(0, (pet.updatedAt - pet.adoptedAt) / (24 * HOUR)).toFixed(1)} days | Level ${level(pet)}/20 | XP ${pet.xp}/950`,
    `Coins ${pet.coins}/99 | Treats ${pet.inventory.treat}/5 | Toys ${pet.inventory.toy}/3 | Tricks: ${pet.tricks.join(', ') || 'none yet'}`,
    `Achievements: ${pet.achievements.join(', ') || 'a blank page, for now'}`,
    `Last visit: ${new Date(pet.lastVisitedAt).toISOString()} | Last absence: ${pet.lastAbsenceHours.toFixed(1)} hours`,
    pet.status === 'critical' ? 'Collapsed: call vet_pet for an explicit rescue; no pet has been erased.' :
    pet.status === 'runaway'
      ? 'Safe at the sanctuary. Apologize after one hour away to invite them home.'
      : 'Care tip: feed when hungry, play when rested, groom, cuddle, and let them nap.',
  ].join('\n');
}
