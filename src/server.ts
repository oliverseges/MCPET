import { createServer } from 'node:http';
import { createMcpHandler, McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { z } from 'zod';
import { adopt, agentIdSchema, care, HOUR, level, nameSchema, personalitySchema, PetError, speciesSchema, statusText, vet, visit, type Action, type State } from './pet.js';
import { portrait } from './portrait.js';
import { PetStore } from './store.js';
import { appearanceSchema } from './appearance.js';
import { asciiArt, type ArtAction } from './ascii.js';
import { activity, activitySchema } from './activities.js';

export function createPetServer(store: PetStore): McpServer {
  const server = new McpServer({ name: 'mcpet', version: '1.0.0' }, {
    instructions: [
      'MCPET supports one pet per stable agent_id. Before first use choose a unique lowercase agent/conversation key, keep it in your conversation or host configuration, and reuse it on EVERY call and after reconnecting.',
      'Do not derive identity from HTTP sessions or switch keys to bypass a missing/runaway pet. Omitted agent_id uses the shared legacy default slot, including existing pets; use default explicitly when caring for that legacy companion. IDs select slots, not authenticated users.',
      'When the user asks about their pet, call get_pet and present the FULL pet card: portrait plus health, hunger, happiness, love, cleanliness, and energy, level and inventory. Do not return only a mood summary. Tool results always include the PNG card and text meters when a pet exists; display the image when the host supports it and explain any host image limitation honestly.',
      'Relay the action reaction and fenced ASCII art alongside the card. Adopt only when asked to adopt. Any animal, imaginary creature, or hybrid is allowed in species.',
      'For a matching portrait, design the optional appearance yourself using its safe 320x320 vector-shape template; no image-generation service is required. Draw body/head/features back-to-front and position the automatic animated face.',
      'Cat/dog/bunny have built-in portraits; others use an explicitly labeled generic portrait if appearance is omitted. set_pet_appearance redraws only the selected companion.',
      'release_pet removes only that slot and permits re-adoption: call it only when explicitly asked to get rid of/release that pet and pass confirm=true.',
      'Hunger 100 causes 6 health damage per real hour, including offline time; health zero means critical collapse, not death or deletion. Recommend vet_pet for explicit rescue/healing. Critical pets cannot do ordinary activities. Do not automatically rescue or operate other slots.',
      'Absences of 8+ hours cause loneliness and personality-specific complaints on the next successful visit. A successful get_pet, care, rescue, or interactive activity counts as a visit; listing tools, errors, appearance editing, shop and journal do not. Relay absence complaints, not just numbers.',
      'pet_activity offers species-neutral adventures, learning/performing tricks, bounded treat/toy supplies, a coin shop, and the latest 20 diary memories. Respect costs and cooldown feedback. Positive care earns limited XP/coins; do not loop actions to farm rewards.',
      'Never call mistreat_pet unless the user explicitly requests fictional mistreatment. Do not autonomously farm care or erase data.',
    ].join(' '),
  });
  const agentInput = { agent_id: agentIdSchema.default('default') };

  async function result(agentId: string, operation: (state: State, now: number) => string, action: ArtAction = 'status', countsAsVisit = true): Promise<CallToolResult> {
    const { state, value } = await store.transact((state, now) => {
      try {
        const text = operation(state, now);
        const greeting = countsAsVisit && state.pet ? visit(state.pet, now) : '';
        return { text: greeting ? `${greeting}\n${text}` : text, isError: false };
      } catch (error) {
        if (!(error instanceof PetError)) throw error;
        return { text: error.message, isError: true };
      }
    }, agentId);
    const pet = state.pet;
    return {
      isError: value.isError,
      content: [
        { type: 'text', text: pet
          ? `Pet slot: ${agentId}\n${value.text}\n\n${asciiArt(pet, value.isError ? 'status' : action)}\n\n${statusText(pet)}${!pet.appearance && !['cat', 'dog', 'bunny'].includes(pet.species.toLowerCase())
            ? '\nPortrait: generic companion. Supply a vector template with set_pet_appearance for a matching creature drawing.' : ''}`
          : `Pet slot: ${agentId}\n${value.text}\n\n${asciiArt(null, value.isError ? 'status' : action)}` },
        ...(pet ? [{ type: 'image' as const, mimeType: 'image/png', data: (await portrait(pet)).toString('base64') }] : []),
      ],
      structuredContent: {
        agent_id: agentId, reaction: value.text, pet,
        summary: pet ? { level: level(pet), ageDays: Math.max(0, (pet.updatedAt - pet.adoptedAt) / (24 * HOUR)) } : null,
      },
    };
  }

  server.registerTool('adopt_pet', {
    title: 'Adopt a companion',
    description: 'Adopt any real animal, made-up creature, or combination of animals into the selected stable agent_id slot. For non-preset creatures, design appearance using the shape template; otherwise a generic portrait is used. Cat, dog, and bunny presets remain available. One pet per agent_id; never replaces an existing pet. Release that pet explicitly before adopting again. Returns its PNG portrait and care meters.',
    inputSchema: z.object({
      ...agentInput,
      name: nameSchema,
      species: speciesSchema.default('cat'),
      appearance: appearanceSchema.optional(),
      personality: personalitySchema.default('curious'),
    }).strict(),
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, ({ agent_id, name, species, appearance, personality }) => result(agent_id, (state, now) => adopt(state, name, species, now, appearance, personality), 'adopt'));

  server.registerTool('set_pet_appearance', {
    title: 'Draw your companion',
    description: 'Draw or refine the existing pet with an agent-authored 320x320 vector template: layered ellipses, rectangles, polygons, and lines. Supports arbitrary animal features and hybrids without image-generation services. Replaces only appearance, never name, species, history, or care meters (apart from normal elapsed time). Returns the updated native PNG and status.',
    inputSchema: z.object({ ...agentInput, appearance: appearanceSchema }).strict(),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ agent_id, appearance }) => result(agent_id, state => {
    if (!state.pet) throw new PetError('No pet yet. Ask to adopt one first.');
    state.pet.appearance = appearance;
    return `${state.pet.name} has a new portrait. Same companion, same big feelings.`;
  }, 'draw', false));

  server.registerTool('release_pet', {
    title: 'Release this companion',
    description: 'Only when the user explicitly asks to get rid of or release their pet: remove the pet from the selected stable agent_id slot, allowing adoption again. Requires confirm=true. The fictional pet goes safely to a sanctuary. Other agents and the legacy default pet are untouched unless their exact slot was selected. This removes that slot\'s saved identity, appearance, and care history; there is no undo tool.',
    inputSchema: z.object({ ...agentInput, confirm: z.literal(true) }).strict(),
    annotations: { destructiveHint: true, idempotentHint: false, openWorldHint: false },
  }, ({ agent_id }) => result(agent_id, state => {
    if (!state.pet) throw new PetError('This agent slot has no pet to release.');
    const name = state.pet.name;
    state.pet = null;
    return `${name} moved safely to the neighborhood sanctuary. This pet slot is now empty; you can adopt another companion.`;
  }, 'release', false));

  server.registerTool('vet_pet', {
    title: 'Vet visit or rescue',
    description: 'Explicitly rescue a critically collapsed pet or heal an unwell pet in this agent_id slot. Restores 60 health (max 100), caps hunger at 35, restores minimum energy 55/happiness 40/cleanliness 70 and clears critical neglect. Preserves identity, appearance, XP, inventory, tricks and memories. No coins required, no automatic rescue, and no death simulation. Runaway pets must first return through apology. Returns the full card and ASCII.',
    inputSchema: z.object(agentInput).strict(),
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, ({ agent_id }) => result(agent_id, (state, now) => {
    if (!state.pet) throw new PetError('No pet yet. Ask to adopt one first.');
    return vet(state.pet, now);
  }, 'vet'));

  server.registerTool('pet_activity', {
    title: 'Hobbies, supplies, and memories',
    description: 'Have fun with the selected pet: adventure (garden/stargaze/treasure_hunt), learn_trick or perform_trick (wave/spin/bow), use_item or buy_item (treat/toy), or read journal. The activity object advertises the exact fields for each kind. Adventures cost 20 energy and share a 2-hour cooldown; learning costs 10 energy/30-minute cooldown; performances cost 5 energy/10-minute cooldown. Treats cost 2 coins, toys 4; bounded inventory. Journal and shop do not count as visits. Always returns the full pet card, ASCII, and structured state.',
    inputSchema: z.object({ ...agentInput, activity: activitySchema }).strict(),
    annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, ({ agent_id, activity: input }) => {
    const art = {
      adventure: 'adventure', learn_trick: 'train', perform_trick: 'perform',
      use_item: 'item', buy_item: 'shop', journal: 'journal',
    } as const;
    return result(agent_id, (state, now) => {
      if (!state.pet) throw new PetError('No pet yet. Ask to adopt one first.');
      return activity(state.pet, input, now);
    }, art[input.kind], !['journal', 'buy_item'].includes(input.kind));
  });

  server.registerTool('get_pet', {
    title: 'Show the full pet card',
    description: 'When asked about the selected agent_id pet, return and show its FULL card: native PNG portrait with health, hunger, happiness, love, cleanliness, and energy meters, matching text stats, age/level/XP, inventory, mood, ASCII art, and care advice. Counts as a visit; after 8+ hours away the pet complains in its personality. Time passes even offline; hunger 100 damages health and health zero needs vet_pet rescue. Works for every species/template. No pet yet? Ask to adopt one.',
    inputSchema: z.object(agentInput).strict(),
    annotations: { destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ agent_id }) => result(agent_id, state => state.pet
    ? `A little update from ${state.pet.name}.`
    : 'Your pet corner is empty. Adopt any animal, imaginary creature, or hybrid with adopt_pet.'));

  const actions: [string, Action, string][] = [
    ['feed_pet', 'feed', 'Feed a hungry pet a balanced meal. Refuses when already full; lowers hunger and increases affection.'],
    ['play_with_pet', 'play', 'Play with your pet to raise happiness and love. Uses energy, adds hunger and a little dirt. Feed very hungry pets and rest tired pets first.'],
    ['groom_pet', 'groom', 'Gently brush and clean your pet. Raises cleanliness, happiness, and love.'],
    ['cuddle_pet', 'cuddle', 'Offer gentle affection and cuddles. Raises love and happiness.'],
    ['rest_pet', 'rest', 'Give your pet a cozy restorative nap, recovering 35 energy immediately without advancing the clock.'],
    ['mistreat_pet', 'mistreat', 'Fictional, non-graphic teasing or scolding, ONLY on explicit user request. Reduces love and happiness; three boundary warnings make the pet run away to a safe sanctuary. Never use as ordinary care.'],
    ['apologize_to_pet', 'apologize', 'Apologize gently: removes one warning at home. If your pet ran away, invites it home after one real hour away with reset warnings and fragile trust.'],
  ];
  for (const [name, action, description] of actions) {
    server.registerTool(name, {
      description: `${description} Returns action-aware ASCII art, all text care meters, and a native PNG pet card for the selected agent_id.`,
      inputSchema: z.object(agentInput).strict(),
      annotations: { destructiveHint: action === 'mistreat', idempotentHint: false, openWorldHint: false },
    }, ({ agent_id }) => result(agent_id, (state, now) => {
      if (!state.pet) throw new PetError('No pet yet. Ask to adopt one first.');
      return care(state.pet, action, now);
    }, action));
  }
  return server;
}

export async function startServer(options: { dataDir: string; port?: number; clock?: () => number }) {
  const store = await PetStore.create(options.dataDir, options.clock);
  const handler = createMcpHandler(() => createPetServer(store), { responseMode: 'json' });
  const nodeHandler = toNodeHandler(handler, {
    maxRequestBodySize: 32_768,
    onerror: error => console.error('MCP request failed:', error),
  });
  const validHost = localhostHostValidation();
  const validOrigin = localhostOriginValidation();
  const http = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (req, res) => {
    if (!validHost(req, res) || !validOrigin(req, res)) return;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', name: 'mcpet', version: '1.0.0' }));
    } else if (req.url === '/mcp') {
      void nodeHandler({
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        [Symbol.asyncIterator]: () => req[Symbol.asyncIterator](),
      }, res).catch(error => {
        console.error('HTTP request failed:', error);
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Use /mcp for Streamable HTTP MCP or /health for readiness.\n');
    }
  });
  try {
    await new Promise<void>((resolve, reject) => {
      http.once('error', reject);
      http.listen(options.port ?? 3000, '127.0.0.1', () => {
        http.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    await handler.close();
    await store.close();
    throw error;
  }
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('No TCP listening address.');
  return {
    port: address.port,
    async close() {
      const closed = new Promise<void>((resolve, reject) => http.close(error => error ? reject(error) : resolve()));
      await handler.close();
      http.closeIdleConnections();
      await closed;
      await store.close();
    },
  };
}
