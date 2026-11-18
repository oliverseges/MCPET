import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import sharp from 'sharp';
import { z } from 'zod';
import { startServer } from '../src/server.js';
import { HOUR, petSchema } from '../src/pet.js';

test('real HTTP MCP discovery, native PNG, validation, care, runaway, and persistence', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-http-'));
  let now = HOUR;
  let app = await startServer({ dataDir: dir, port: 0, clock: () => now });
  let client = new Client({ name: 'mcpet-test', version: '1.0.0' });
  const connect = () => client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`)));
  try {
    await connect();
    const listed = await client.listTools();
    assert.equal(listed.tools.length, 13);
    assert.ok(listed.tools.some(tool => tool.name === 'groom_pet'));
    const call = (name: string, args = {}) => client.callTool({ name, arguments: args });
    assert.equal((await call('feed_pet')).isError, true);
    assert.equal((await call('adopt_pet', { name: '<script>', species: 'cat' })).isError, true);
    assert.equal((await call('adopt_pet', { name: 'Mochi', species: '   ' })).isError, true);
    const adopted = await call('adopt_pet', { name: 'Mochi', species: 'cat' });
    assert.equal(adopted.isError, false);
    const image = adopted.content.find(block => block.type === 'image');
    assert.ok(image && image.type === 'image');
    const png = Buffer.from(image.data, 'base64');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const metadata = await sharp(png).metadata();
    assert.equal(metadata.width, 800);
    assert.equal(metadata.height, 540);
    assert.equal((await call('adopt_pet', { name: 'Replacement' })).isError, true);
    for (const [name, caption] of [
      ['feed_pet', 'nom nom'], ['play_with_pet', 'boing!'], ['groom_pet', 'brush brush'],
      ['cuddle_pet', 'warm lap'], ['rest_pet', 'cozy nap'],
    ] as const) {
      const actionResult = await call(name);
      assert.equal(actionResult.isError, false, name);
      const text = actionResult.content.find(block => block.type === 'text');
      assert.ok(text?.type === 'text' && text.text.includes('```text') && text.text.includes(caption));
    }
    for (let i = 0; i < 3; i++) await call('mistreat_pet');
    const away = await call('get_pet');
    assert.match(JSON.stringify(away.structuredContent), /"status":"runaway"/);
    assert.ok(away.content.some(block => block.type === 'text' && block.text.includes('safe at the sanctuary')));
    assert.equal((await call('apologize_to_pet')).isError, true);
    await client.close();
    await app.close();
    now += HOUR;
    app = await startServer({ dataDir: dir, port: 0, clock: () => now });
    client = new Client({ name: 'mcpet-restart-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await connect();
    assert.match(JSON.stringify((await call('get_pet')).structuredContent), /"status":"runaway"/);
    assert.equal((await call('apologize_to_pet')).isError, false);
    assert.match(JSON.stringify((await call('get_pet')).structuredContent), /"name":"Mochi"/);
    const base = `http://127.0.0.1:${app.port}`;
    assert.equal((await fetch(`${base}/health`)).status, 200);
    const rebindingStatus = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(`${base}/health`, { headers: { Host: 'evil.example' } }, res => {
        res.resume();
        resolve(res.statusCode);
      });

      req.on('error', reject);
      req.end();
    });
    assert.equal(rebindingStatus, 403);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { Origin: 'null' } })).status, 403);
    assert.equal((await fetch(`${base}/mcp`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(40_000),
    })).status, 413);
  } finally {
    await client.close();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('arbitrary hybrid adoption and agent-authored portrait updates persist over HTTP without resetting care', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mcpet-creature-'));
  let app = await startServer({ dataDir: dir, port: 0, clock: () => HOUR });
  let client = new Client({ name: 'creature-test', version: '1.0.0' });
  const connect = () => client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${app.port}/mcp`)));
  const appearance = {
    shapes: [
      { type: 'polygon', points: [{ x: 30, y: 80 }, { x: 130, y: 140 }, { x: 70, y: 220 }], fill: '#ffc977' },
      { type: 'ellipse', cx: 160, cy: 205, rx: 65, ry: 75, fill: '#a9cfb8' },
      { type: 'ellipse', cx: 160, cy: 130, rx: 80, ry: 65, fill: '#a9cfb8' },
    ],
  };
  try {
    await connect();
    const call = (name: string, args = {}) => client.callTool({ name, arguments: args });
    const adoption = await call('adopt_pet', { name: 'Pip', species: 'owl & axolotl <cloud-dragon>', appearance });
    assert.equal(adoption.isError, false);
    assert.ok(adoption.content.some(block => block.type === 'image'));
    assert.ok(adoption.content.some(block => block.type === 'text' && block.text.includes('/|___|')));
    assert.match(JSON.stringify(adoption.structuredContent), /owl & axolotl <cloud-dragon>/);
    const before = (await call('play_with_pet')).structuredContent;
    const recolored = { ...appearance, shapes: appearance.shapes.map(shape => ({ ...shape, fill: '#edb7c8' })) };
    const redesigned = await call('set_pet_appearance', { appearance: recolored });
    assert.equal(redesigned.isError, false);
    const petResult = z.object({ pet: petSchema });
    const beforePet = petResult.parse(before).pet;
    const afterPet = petResult.parse(redesigned.structuredContent).pet;
    const { appearance: oldArt, ...beforeIdentityAndCare } = beforePet;
    const { appearance: newArt, ...afterIdentityAndCare } = afterPet;
    assert.deepEqual(afterIdentityAndCare, beforeIdentityAndCare);
    assert.notDeepEqual(oldArt, newArt);
    const originalImage = adoption.content.find(block => block.type === 'image');
    const updatedImage = redesigned.content.find(block => block.type === 'image');
    assert.ok(originalImage?.type === 'image' && updatedImage?.type === 'image');
    assert.notEqual(updatedImage.data, originalImage.data);
    const invalid = await call('set_pet_appearance', {
      appearance: { shapes: [{ type: 'rect', x: 0, y: 0, width: 320, height: 320, fill: 'url(https://example.com/image)' }] },
    });
    assert.equal(invalid.isError, true);
    await client.close();
    await app.close();
    app = await startServer({ dataDir: dir, port: 0, clock: () => HOUR });
    client = new Client({ name: 'creature-restart-test', version: '1.0.0' });
    await connect();
    const restored = await call('get_pet');
    assert.deepEqual(petResult.parse(restored.structuredContent).pet, afterPet);
    const restoredImage = restored.content.find(block => block.type === 'image');
    assert.ok(restoredImage?.type === 'image');
    assert.equal(restoredImage.data, updatedImage.data);
    const cardText = restored.content.find(block => block.type === 'text');
    assert.ok(cardText?.type === 'text');
    for (const meter of ['Health', 'Hunger', 'Happiness', 'Love', 'Cleanliness', 'Energy']) {
      assert.ok(cardText.text.includes(meter), `Full arbitrary-species status card includes ${meter}`);
    }
    assert.equal((await sharp(Buffer.from(restoredImage.data, 'base64')).metadata()).width, 800);
  } finally {
    await client.close();
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
