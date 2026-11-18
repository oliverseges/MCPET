import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './server.js';

const portText = process.env.PORT ?? '3000';
if (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) {
  throw new Error('PORT must be an integer from 1 to 65535.');
}
// Source and compiled entry points both resolve the project-local data directory.
const projectData = import.meta.url.endsWith('/dist/src/index.js')
  ? fileURLToPath(new URL('../../data/', import.meta.url))
  : fileURLToPath(new URL('../data/', import.meta.url));
const dataDir = resolve(process.env.MCPET_DATA_DIR ?? projectData);
const app = await startServer({ port: Number(portText), dataDir });
console.log(`MCPET ready: http://127.0.0.1:${app.port}/mcp`);
console.log(`Health: http://127.0.0.1:${app.port}/health`);
console.log(`Pet data: ${dataDir}`);
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    void app.close().then(() => process.exit(0), error => {
      console.error('Shutdown failed:', error);
      process.exit(1);
    });
  });
}
