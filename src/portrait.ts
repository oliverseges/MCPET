import sharp from 'sharp';
import { HOUR, level, mood, type Pet } from './pet.js';
import { drawAppearance } from './appearance.js';

const escape = (text: string) => text.replace(/[<>&"']/g, char => ({
  '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
})[char]!);

export async function portrait(pet: Pet): Promise<Buffer> {
  const away = pet.status === 'runaway';
  const sad = pet.health < 30 || pet.happiness < 30 || pet.hunger >= 85 || pet.strikes > 0;
  const preset = pet.species.toLowerCase();
  const fur = preset === 'cat' ? '#f6bc72' : preset === 'dog' ? '#c99570' : preset === 'bunny' ? '#ded3f4' : '#a9cfb8';
  const ears = preset === 'bunny'
    ? `<ellipse cx="153" cy="118" rx="24" ry="78" fill="${fur}" transform="rotate(-12 153 118)"/><ellipse cx="235" cy="118" rx="24" ry="78" fill="${fur}" transform="rotate(12 235 118)"/><ellipse cx="153" cy="110" rx="10" ry="47" fill="#edb7c8"/><ellipse cx="235" cy="110" rx="10" ry="47" fill="#edb7c8"/>`
    : preset === 'cat'
      ? `<path d="M111 183 L112 87 L178 148 M216 148 L279 87 L280 188" fill="${fur}" stroke="#715344" stroke-width="4"/><path d="M124 145 L124 109 L154 141 M239 141 L267 109 L267 150" fill="#edb7ac"/>`
      : preset === 'dog'
        ? `<ellipse cx="111" cy="183" rx="33" ry="65" fill="#926849" transform="rotate(18 111 183)"/><ellipse cx="278" cy="183" rx="33" ry="65" fill="#926849" transform="rotate(-18 278 183)"/>`
        : '';
  const face = pet.appearance?.face ?? { x: 160, y: 139, scale: 1, visible: true };
  const speciesCharacters = Array.from(pet.species);
  const speciesLines = [speciesCharacters.slice(0, 40).join(''), speciesCharacters.slice(40).join('')];
  const rows: [string, number, string][] = [
    ['HEALTH', pet.health, '#de8b86'],
    ['HUNGER', pet.hunger, '#eab26a'], ['HAPPINESS', pet.happiness, '#88c9a1'],
    ['LOVE', pet.love, '#ec9fb3'], ['CLEANLINESS', pet.cleanliness, '#8ebedb'],
    ['ENERGY', pet.energy, '#b8a4df'],
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="540" viewBox="0 0 800 540">
    <defs><clipPath id="creature"><rect x="36" y="70" width="320" height="320"/></clipPath></defs>
    <rect width="800" height="540" rx="28" fill="#f8f3e9"/>
    <rect x="16" y="16" width="768" height="508" rx="22" fill="none" stroke="#e5ddce" stroke-width="2"/>
    <text x="42" y="55" font-family="sans-serif" font-size="16" font-weight="bold" letter-spacing="4" fill="#62766b">MCPET / YOUR CHAT COMPANION</text>
    <ellipse cx="196" cy="363" rx="126" ry="17" fill="#e6ddcc"/>
    ${away ? `<rect x="91" y="128" width="210" height="210" rx="16" fill="#dbe9df"/><path d="M73 144 L196 66 L319 144" fill="#93b3a0"/><rect x="158" y="219" width="76" height="119" rx="35" fill="#f8f3e9"/><text x="196" y="189" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#365246">SANCTUARY</text><path d="M122 397 Q195 365 270 397" fill="none" stroke="#93b3a0" stroke-width="3" stroke-dasharray="6 8"/>`
      : `<g ${pet.appearance ? 'clip-path="url(#creature)"' : ''}>
      ${pet.appearance ? `<g transform="translate(36 70)">${drawAppearance(pet.appearance)}</g>`
        : `<ellipse cx="196" cy="301" rx="76" ry="59" fill="${fur}"/>
      ${ears}<ellipse cx="196" cy="209" rx="94" ry="83" fill="${fur}" stroke="#715344" stroke-width="3"/>
      <ellipse cx="155" cy="348" rx="28" ry="15" fill="${fur}"/><ellipse cx="236" cy="348" rx="28" ry="15" fill="${fur}"/>`}
      ${face.visible ? `<g transform="translate(${36 + face.x} ${70 + face.y}) scale(${face.scale}) translate(-196 -209)">
      <ellipse cx="146" cy="236" rx="16" ry="9" fill="#e8a0a0" opacity=".65"/><ellipse cx="246" cy="236" rx="16" ry="9" fill="#e8a0a0" opacity=".65"/>
      ${pet.status === 'critical' || pet.energy < 20 ? '<path d="M145 211 Q157 220 168 211 M225 211 Q237 220 248 211" fill="none" stroke="#443c39" stroke-width="5" stroke-linecap="round"/>' : '<ellipse cx="157" cy="208" rx="7" ry="10" fill="#443c39"/><ellipse cx="235" cy="208" rx="7" ry="10" fill="#443c39"/><circle cx="159" cy="205" r="2" fill="white"/><circle cx="237" cy="205" r="2" fill="white"/>'}
      <path d="M187 228 Q196 222 205 228 L196 237 Z" fill="#9e6870"/>
      <path d="${sad ? 'M180 254 Q196 240 212 254' : 'M177 246 Q196 268 215 246'}" fill="none" stroke="#715344" stroke-width="3" stroke-linecap="round"/></g>` : ''}
      ${pet.cleanliness <= 20 ? '<path d="M134 282 l16 9 m-2 -18 l-9 23 M239 298 l18 8 m-6 -17 l-9 23" stroke="#92775b" stroke-width="4"/>' : ''}
      ${pet.love >= 80 ? '<path d="M287 240 C264 219 278 202 289 216 C302 199 322 220 287 240" fill="#df879f"/>' : ''}</g>`}
    ${pet.health < 30 ? '<rect x="295" y="322" width="38" height="38" rx="9" fill="#fff5ec" stroke="#de8b86"/><path d="M314 330 v22 M303 341 h22" stroke="#cd7471" stroke-width="6"/>' : ''}
    <text x="400" y="116" font-family="sans-serif" font-size="${pet.name.length > 18 ? 20 : pet.name.length > 14 ? 24 : 30}" font-weight="bold" fill="#344b42">${escape(pet.name)}</text>
    <text x="400" y="142" font-family="sans-serif" font-size="16" fill="#66776e">${escape(mood(pet))}</text>
    ${speciesLines.map((line, index) => line ? `<text x="400" y="${160 + index * 14}" font-family="sans-serif" font-size="12" fill="#66776e">${escape(line)}</text>` : '').join('')}
    ${rows.map(([label, value, color], i) => {
      const y = 185 + i * 39;
      return `<text x="400" y="${y}" font-family="sans-serif" font-size="11" letter-spacing="1.5" fill="#66776e">${label}</text><text x="739" y="${y}" text-anchor="end" font-family="sans-serif" font-size="12" fill="#344b42">${Math.round(value)}/100</text><rect x="400" y="${y + 8}" width="340" height="10" rx="5" fill="#e6e2d9"/><rect x="400" y="${y + 8}" width="${3.4 * value}" height="10" rx="5" fill="${color}"/>`;
    }).join('')}
    <text x="42" y="442" font-family="sans-serif" font-size="13" fill="#344b42">${pet.personality} / Level ${level(pet)} / XP ${pet.xp} / Age ${Math.max(0, (pet.updatedAt - pet.adoptedAt) / (24 * HOUR)).toFixed(1)} days</text>
    <text x="42" y="467" font-family="sans-serif" font-size="13" fill="#66776e">Coins ${pet.coins}/99 / Treats ${pet.inventory.treat}/5 / Toys ${pet.inventory.toy}/3 / Tricks ${pet.tricks.length}/3 / Badges ${pet.achievements.length}/5</text>
    <text x="42" y="504" font-family="sans-serif" font-size="12" fill="#66776e">${pet.status === 'critical'
      ? 'Collapsed, not forgotten. Call vet_pet for a rescue and a warm recovery blanket.'
      : away ? 'Taking space. Safe, cared for, and waiting for genuine kindness.'
        : 'Visit, care, learn, explore. Hunger is better low; all other meters, high.'}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
