import { z } from 'zod';
import { achievement, award, clamp, HOUR, PetError, recordEvent, trickSchema, type Pet } from './pet.js';

const itemSchema = z.enum(['treat', 'toy']);
export const activitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('adventure'), destination: z.enum(['garden', 'stargaze', 'treasure_hunt']) }).strict(),
  z.object({ kind: z.literal('learn_trick'), trick: trickSchema }).strict(),
  z.object({ kind: z.literal('perform_trick'), trick: trickSchema }).strict(),
  z.object({ kind: z.literal('use_item'), item: itemSchema }).strict(),
  z.object({ kind: z.literal('buy_item'), item: itemSchema }).strict(),
  z.object({ kind: z.literal('journal') }).strict(),
]).describe('Choose one bounded activity. Adventures have a shared 2-hour cooldown; learning 30 minutes; performances 10 minutes. Journal shows the last 20 memories, inventory, and achievements.');
export type Activity = z.infer<typeof activitySchema>;

function ready(pet: Pet, energy: number, hunger: number) {
  if (pet.status !== 'home') throw new PetError(pet.status === 'critical'
    ? 'Your pet has collapsed: call vet_pet for a rescue first.'
    : 'Your pet is at the sanctuary. Apologize to invite them home first.');
  if (pet.health < 30) throw new PetError('Your pet is unwell (health below 30). Visit the vet before this activity.');
  if (pet.energy < energy) throw new PetError(`Your pet needs ${energy} energy for this activity. Rest first.`);
  if (pet.hunger >= hunger) throw new PetError('Your pet is too hungry for this activity. Feed them first.');
}

function cooldown(last: number | null, now: number, duration: number) {
  if (last !== null && now - last < duration) {
    throw new PetError(`Take a breather: this activity is ready in ${Math.ceil((duration - (now - last)) / 60_000)} minutes.`);
  }
}

export function activity(pet: Pet, input: Activity, now: number): string {
  let message: string;
  switch (input.kind) {
    case 'journal':
      return `${pet.name}'s diary (latest ${pet.diary.length}/20):\n${pet.diary.map(entry => `${new Date(entry.at).toISOString()} - ${entry.text}`).join('\n') || 'No memories yet.'}`;
    case 'buy_item': {
      const item = input.item;
      const cap = item === 'treat' ? 5 : 3;
      const price = item === 'treat' ? 2 : 4;
      if (pet.inventory[item] >= cap) throw new PetError(`${item} inventory is full (${cap}). Use one before buying more.`);
      if (pet.coins < price) throw new PetError(`A ${item} costs ${price} coins. Earn coins through kind care or adventures.`);
      pet.coins -= price;
      pet.inventory[item]++;
      message = `Bought one ${item} for ${price} coins.`;
      break;
    }
    case 'use_item':
      if (pet.inventory[input.item] < 1) throw new PetError(`No ${input.item} left. Buy one with earned coins.`);
      ready(pet, input.item === 'toy' ? 10 : 0, input.item === 'toy' ? 85 : 101);
      if (input.item === 'treat' && pet.hunger < 5) throw new PetError('Your pet is full. Save that treat for later.');
      pet.inventory[input.item]--;
      if (input.item === 'treat') {
        pet.hunger = clamp(pet.hunger - 15);
        pet.happiness = clamp(pet.happiness + 12);
        pet.love = clamp(pet.love + 5);
        message = 'A special treat! The crumbs have mysteriously vanished. Hunger -15, happiness +12, love +5.';
      } else {
        pet.energy -= 10;
        pet.hunger = clamp(pet.hunger + 5);
        pet.happiness = clamp(pet.happiness + 20);
        pet.love = clamp(pet.love + 5);
        message = 'One squeaky toy has fulfilled its heroic destiny. Happiness +20, love +5, energy -10.';
      }
      break;
    case 'adventure': {
      ready(pet, 25, 80);
      cooldown(pet.adventureAt, now, 2 * HOUR);
      const stories = {
        garden: 'Discovered a moonleaf and negotiated a friendship treaty with a shiny pebble.',
        stargaze: 'Found a constellation shaped suspiciously like a snack. Named it The Great Nibble.',
        treasure_hunt: 'Unearthed a bottle cap of legendary importance. The treasure council approves.',
      };
      pet.energy -= 20;
      pet.hunger = clamp(pet.hunger + 10);
      pet.cleanliness = clamp(pet.cleanliness - 5);
      pet.happiness = clamp(pet.happiness + 15);
      pet.adventureAt = now;
      const earned = award(pet, 15, 3);
      const foundTreat = pet.inventory.treat < 5;
      if (foundTreat) pet.inventory.treat++;
      achievement(pet, 'trailblazer');
      message = `${stories[input.destination]} +${earned.xp} XP, +${earned.coins} coins${foundTreat ? ', +1 treat' : ' (treat pouch already full)'}.`;
      break;
    }
    case 'learn_trick':
      if (pet.tricks.includes(input.trick)) throw new PetError(`Already knows ${input.trick}. Try performing it!`);
      ready(pet, 15, 85);
      cooldown(pet.trainingAt, now, HOUR / 2);
      pet.energy -= 10;
      pet.hunger = clamp(pet.hunger + 5);
      pet.tricks.push(input.trick);
      pet.trainingAt = now;
      const learned = award(pet, 10);
      achievement(pet, 'trickster');
      message = `Learned ${input.trick}! All bodies welcome: a wave, spin, or bow can be performed in this creature's own style. +${learned.xp} XP.`;
      break;
    case 'perform_trick':
      if (!pet.tricks.includes(input.trick)) throw new PetError(`Has not learned ${input.trick}. Learn it first.`);
      ready(pet, 5, 85);
      cooldown(pet.performanceAt, now, HOUR / 6);
      pet.energy -= 5;
      pet.hunger = clamp(pet.hunger + 2);
      pet.happiness = clamp(pet.happiness + 8);
      pet.love = clamp(pet.love + 3);
      pet.performanceAt = now;
      const performed = award(pet, 3);
      message = `Performed ${input.trick} with world-class enthusiasm. The imaginary crowd goes wild. +${performed.xp} XP.`;
      break;
  }
  if (pet.hunger < 90 && pet.happiness > 10 && pet.cleanliness > 5) pet.neglectedHours = 0;
  if (pet.love >= 90) achievement(pet, 'best_friends');
  recordEvent(pet, now, message);
  return `${pet.name}: ${message}`;
}
