import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';
import { adopt, HOUR, petSchema, type State } from '../src/pet.js';
import { startServer } from '../src/server.js';

test('agent slots isolate care and release, survive reconnection, and preserve the legacy default pet', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-agents-'));
  const legacy: State = { version: 1, pet: null };
  adopt(legacy, 'Waffles', 'bunny', HOUR);
  await writeFile(join(dir, 'pet.json'), JSON.stringify(legacy));
  let app = await startServer({ dataDir: dir, port: 0, clock: () => HOUR });
  let client = new Client({ name: 'agent-slot-test', version: '1.0.0' });
  const connect = () => client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`)));
  const petResult = z.object({ agent_id: z.string(), pet: petSchema.nullable() });
  try {
    await connect();
    const call = (agent_id: string, name: string, args = {}) => client.callTool({ name, arguments: { agent_id, ...args } });
    const getPet = async (id: string) => petResult.parse((await call(id, 'get_pet')).structuredContent).pet;
    assert.equal(await getPet('constructor'), null);
    assert.equal((await call('alpha', 'adopt_pet', { name: 'Nova', species: 'moon axolotl' })).isError, false);
    assert.equal((await call('beta', 'adopt_pet', { name: 'Orbit', species: 'flying fox-octopus' })).isError, false);
    const beta = await getPet('beta');
    await call('alpha', 'feed_pet');
    await call('alpha', 'play_with_pet');
    await call('alpha', 'groom_pet');
    await call('alpha', 'cuddle_pet');
    await call('alpha', 'rest_pet');
    await call('alpha', 'mistreat_pet');
    await call('alpha', 'apologize_to_pet');
    await call('alpha', 'set_pet_appearance', {
      appearance: { shapes: [{ type: 'ellipse', cx: 160, cy: 160, rx: 100, ry: 100 }] },
    });
    assert.deepEqual(await getPet('beta'), beta);
    assert.deepEqual(await getPet('default'), legacy.pet);
    const omittedId = await client.callTool({ name: 'get_pet', arguments: {} });
    assert.equal(petResult.parse(omittedId.structuredContent).agent_id, 'default');
    assert.deepEqual(petResult.parse(omittedId.structuredContent).pet, legacy.pet);
    assert.equal((await call('alpha', 'release_pet', { confirm: false })).isError, true);
    assert.equal((await call('alpha', 'release_pet')).isError, true);
    assert.equal((await getPet('alpha'))?.name, 'Nova');
    const released = await call('alpha', 'release_pet', { confirm: true });
    assert.equal(released.isError, false);
    assert.ok(released.content.some(block => block.type === 'text' && block.text.includes('empty pet corner')));
    assert.equal(await getPet('alpha'), null);
    assert.deepEqual(await getPet('beta'), beta);
    assert.deepEqual(await getPet('default'), legacy.pet);
    assert.equal((await call('alpha', 'adopt_pet', { name: 'Sol', species: 'starlight pangolin' })).isError, false);
    for (const agent_id of ['../default', 'alpha/beta', 'alpha\\beta', '__proto__', '', 'UPPER', 'a'.repeat(65)]) {
      assert.equal((await call(agent_id, 'get_pet')).isError, true, agent_id);
      assert.equal((await call(agent_id, 'release_pet', { confirm: true })).isError, true, agent_id);
    }
    await client.close();
    await app.close();
    app = await startServer({ dataDir: dir, port: 0, clock: () => HOUR });
    client = new Client({ name: 'different-http-client', version: '1.0.0' });
    await connect();
    assert.equal((await getPet('alpha'))?.name, 'Sol');
    assert.deepEqual(await getPet('beta'), beta);
    assert.deepEqual(await getPet('default'), legacy.pet);
    await call('default', 'release_pet', { confirm: true });
    assert.equal(await getPet('default'), null);
    assert.deepEqual(await getPet('beta'), beta);
    assert.equal((await getPet('alpha'))?.name, 'Sol');
  } finally {
    await client.close();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
