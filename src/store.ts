import { mkdir, readFile, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import lockfile from 'proper-lockfile';
import { advance, agentIdSchema, migratePet, savedStateSchema, stateSchema, type State } from './pet.js';
import type { z } from 'zod';

export class PetStore {
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;
  private constructor(
    private readonly file: string,
    private readonly release: () => Promise<void>,
    private readonly clock: () => number,
  ) {}

  static async create(directory: string, clock = Date.now): Promise<PetStore> {
    await mkdir(directory, { recursive: true });
    const file = join(directory, 'pet.json');
    const release = await lockfile.lock(file, { realpath: false, stale: 10_000 });
    const store = new PetStore(file, release, clock);
    try {
      await store.load();
      return store;
    } catch (error) {
      await release();
      throw error;
    }
  }

  private async load(): Promise<z.infer<typeof savedStateSchema>> {
    try {
      return savedStateSchema.parse(JSON.parse(await readFile(this.file, 'utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { version: 1, pet: null };
      throw new Error(`Cannot read pet state at ${this.file}. Restore a valid backup; the file was not overwritten.`, { cause: error });
    }
  }

  transact<T>(operation: (state: State, now: number) => T, agentId = 'default'): Promise<{ value: T; state: State }> {
    if (this.closed) return Promise.reject(new Error('Pet store is closed.'));
    agentIdSchema.parse(agentId);
    const task = this.queue.then(async () => {
      const state = await this.load();
      const now = this.clock();
      const savedPet = agentId === 'default' ? state.pet
        : state.agents && Object.hasOwn(state.agents, agentId) ? state.agents[agentId]! : null;
      const target: State = { version: 2, pet: savedPet ? migratePet(savedPet, now) : null };
      if (target.pet) advance(target.pet, now);
      const value = operation(target, now);
      stateSchema.parse(target);
      state.version = 2;
      if (agentId === 'default') {
        state.pet = target.pet;
      } else {
        if (target.pet) {
          state.agents ??= {};
          state.agents[agentId] = target.pet;
        } else if (state.agents && Object.hasOwn(state.agents, agentId)) {
          delete state.agents[agentId];
        }
      }
      savedStateSchema.parse(state);
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      try {
        const handle = await open(temporary, 'wx', 0o600);
        try {
          await handle.writeFile(`${JSON.stringify(state, null, 2)}\n`, 'utf8');
          await handle.sync();
        } finally {
          await handle.close();
        }
        for (let attempt = 0; ; attempt++) {
          try {
            await rename(temporary, this.file);
            break;
          } catch (error) {
            // Windows virus scanners can briefly hold an otherwise closed destination.
            if (process.platform !== 'win32' || !(error instanceof Error) || !('code' in error)
              || !['EPERM', 'EACCES', 'EBUSY'].includes(String(error.code)) || attempt >= 7) throw error;
            await delay(25 * 2 ** attempt);
          }
        }
      } finally {
        await rm(temporary, { force: true });
      }
      return { value, state: target };
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.queue;
    await this.release();
  }
}
