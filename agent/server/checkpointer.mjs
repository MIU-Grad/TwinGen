/*
 * The graph's checkpointer (D22): LangGraph's in-memory saver, with each thread (one build) also
 * kept in a file in that build's folder, agent/builds/<id>/graph.json. So the graph's progress
 * (which gate a build waits at, what was last sent) survives a restart of the agent server,
 * and deleting a build deletes its graph with it.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MemorySaver } from '@langchain/langgraph';

const FILE = 'graph.json';

// The saver keeps its checkpoints as bytes: write them as base64 in the JSON file.
const replacer = (_key, value) => (value instanceof Uint8Array ? { $bytes: Buffer.from(value).toString('base64') } : value);
const reviver = (_key, value) => (value && typeof value === 'object' && typeof value.$bytes === 'string' ? new Uint8Array(Buffer.from(value.$bytes, 'base64')) : value);

export class FileSaver extends MemorySaver {
  constructor({ dir }) {
    super();
    this.dir = dir;
    this.loaded = new Set();
  }

  file(threadId) {
    return path.join(this.dir, threadId, FILE);
  }

  /** The writes recorded for one thread (their keys name the thread). */
  writeKeys(threadId) {
    return Object.keys(this.writes).filter((key) => {
      try { return JSON.parse(key)[0] === threadId; } catch { return key.includes(threadId); }
    });
  }

  load(threadId) {
    if (!threadId || this.loaded.has(threadId)) return;
    this.loaded.add(threadId);
    const file = this.file(threadId);
    if (!existsSync(file)) return;
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'), reviver);
      if (saved.storage) this.storage[threadId] = Object.assign(Object.create(null), saved.storage);
      for (const [key, value] of Object.entries(saved.writes ?? {})) this.writes[key] = Object.assign(Object.create(null), value);
    } catch { /* a broken file: the build starts its graph again from its stage */ }
  }

  save(threadId) {
    // The store makes each build's folder; a build deleted meanwhile keeps no graph.
    if (!threadId || !existsSync(path.join(this.dir, threadId))) return;
    const writes = Object.fromEntries(this.writeKeys(threadId).map((key) => [key, this.writes[key]]));
    const temp = `${this.file(threadId)}.tmp`;
    writeFileSync(temp, JSON.stringify({ storage: this.storage[threadId] ?? {}, writes }, replacer));
    renameSync(temp, this.file(threadId));
  }

  async getTuple(config) {
    this.load(config.configurable?.thread_id);
    return super.getTuple(config);
  }

  async *list(config, options) {
    this.load(config.configurable?.thread_id);
    yield* super.list(config, options);
  }

  async put(config, checkpoint, metadata) {
    const threadId = config.configurable?.thread_id;
    this.load(threadId);
    const saved = await super.put(config, checkpoint, metadata);
    this.save(threadId);
    return saved;
  }

  async putWrites(config, writes, taskId, taskPath) {
    const threadId = config.configurable?.thread_id;
    this.load(threadId);
    await super.putWrites(config, writes, taskId, taskPath);
    this.save(threadId);
  }

  async deleteThread(threadId) {
    await super.deleteThread(threadId);
    this.loaded.delete(threadId);
  }
}
