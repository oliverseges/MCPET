import type { Action, Pet } from './pet.js';

export type ArtAction = Action | 'adopt' | 'status' | 'draw' | 'release' | 'vet' | 'adventure' | 'train' | 'perform' | 'item' | 'shop' | 'journal';

export function asciiArt(pet: Pet | null, action: ArtAction): string {
  const captions: Record<ArtAction, string> = {
    adopt: '* a new friend arrives *',
    status: '* a little hello *',
    feed: '* nom nom *    [___] dinner',
    play: '* boing! *    o---o toy',
    groom: '* brush brush *    ||||||',
    cuddle: '<3  warm lap acquired  <3',
    rest: 'z Z z ... cozy nap',
    mistreat: '! boundary warning - please be kind !',
    apologize: '<3 sorry, little friend <3',
    draw: '* fresh portrait, same friend *',
    release: '* a safe goodbye at the sanctuary *',
    vet: '[+] warm blanket, brave little patient [+]',
    adventure: '* off on an adventure! *    /\\',
    train: '* practice makes adorable *',
    perform: '* ta-da! *    \\o/',
    item: '* a little surprise from the pouch *',
    shop: '[ supplies ]    o coins o',
    journal: '[ dear diary... ]',
  };
  let drawing: string;
  if (!pet) {
    drawing = String.raw`  .-------.
  | empty |
  '-------'
  empty pet corner`;
  } else if (pet.status === 'critical') {
    drawing = String.raw`  [+] needs a vet
   .-----.
  ( - . - )
  /_______\
  collapsed, not forgotten`;
  } else if (pet.status === 'runaway') {
    drawing = String.raw`     /\
    /__\
   | [] |
   |____|
  safe at the sanctuary`;
  } else {
    switch (pet.species.toLowerCase()) {
      case 'cat':
        drawing = String.raw`  /\_/\
 ( o.o )
  > ^ <`;
        break;
      case 'dog':
        drawing = String.raw` / \_/ \
( o . o )
 /|___|\ `;
        break;
      case 'bunny':
        drawing = String.raw`  (\_/)
  (o.o)
  (")(")`;
        break;
      default:
        drawing = String.raw`  .---.
 ( o o )
 /|___|\ `;
    }
    if (action === 'rest' || pet.energy < 20) {
      drawing = drawing.replaceAll('o', '-');
    }
  }
  return `\`\`\`text\n${captions[action]}\n${drawing}\n\`\`\``;
}
