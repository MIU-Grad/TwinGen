// The crew settings: which provider, model and effort each model role runs on, and the spending caps.
// Saved in agent/config/crew.json (local, gitignored; defaults come from defaultSettings), never in .env
// (keys only) and never under src/. Validated on every load and save.
//
//   loadSettings(root) → settings     saveSettings(root, settings)     applyPreset(name, settings)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { CREW } from './crew.js';
import { PROVIDERS, modelOf } from '../llm/models.js';
import { DEFAULT_CAPS } from '../llm/index.js';

export const SETTINGS_FILE = 'agent/config/crew.json';
export const PRESETS = Object.freeze(['best', 'balanced', 'nano', 'custom']);

const roleSchema = z.object({ provider: z.enum(['claude', 'openai', 'mock']), model: z.string(), effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']) }).strict();
export const settingsSchema = z.object({
  preset: z.enum(PRESETS),
  caps: z.object({ session: z.number().min(0).max(100), total: z.number().min(0).max(1000), station: z.number().min(0).max(100) }).strict(),
  roles: z.record(z.string(), roleSchema),
}).strict().superRefine((s, ctx) => {
  for (const [id, r] of Object.entries(s.roles)) {
    const member = CREW.find((m) => m.id === id);
    if (!member || !member.llm) ctx.addIssue({ code: 'custom', path: ['roles', id], message: `"${id}" is not a model role` });
    if (!modelOf(r.provider, r.model)) ctx.addIssue({ code: 'custom', path: ['roles', id, 'model'], message: `${r.provider} has no model "${r.model}"` });
    else if (!PROVIDERS[r.provider].efforts.includes(r.effort)) ctx.addIssue({ code: 'custom', path: ['roles', id, 'effort'], message: `${r.provider} has no effort "${r.effort}"` });
  }
});

const modelRoles = () => CREW.filter((m) => m.llm);

/** Every model role on Mock: nothing is spent until you choose otherwise. */
export function defaultSettings() {
  return { preset: 'custom', caps: { ...DEFAULT_CAPS }, roles: Object.fromEntries(modelRoles().map((m) => [m.id, { provider: 'mock', model: 'recorded', effort: 'low' }])) };
}

/**
 * Best quality: Claude Opus 5.5 at each role's own effort. Balanced: Sonnet 5.5 for building, Haiku 5.5
 * to talk. GPT-5.4 nano: OpenAI's nano on every role at low effort, as DT_station_gen ran (its
 * recordings were made there, so recorded prompts replay for free).
 */
export function applyPreset(name, settings = defaultSettings()) {
  if (name === 'custom') return { ...settings, preset: 'custom' };
  const roles = {};
  for (const m of modelRoles()) {
    if (name === 'best') roles[m.id] = { ...m.default };
    else if (name === 'nano') roles[m.id] = { provider: 'openai', model: 'gpt-5.4-nano', effort: 'low' };
    else roles[m.id] = m.autonomy === 'talks'
      ? { provider: 'claude', model: 'claude-haiku-5-5', effort: 'medium' }
      : { provider: 'claude', model: 'claude-sonnet-5-5', effort: 'medium' };
  }
  return { ...settings, preset: name, roles };
}

export function parseSettings(data) {
  const base = defaultSettings();
  const merged = { ...base, ...data, caps: { ...base.caps, ...(data?.caps ?? {}) }, roles: { ...base.roles, ...(data?.roles ?? {}) } };
  return settingsSchema.parse(merged);
}

export function loadSettings(root) {
  const path = join(root, SETTINGS_FILE);
  return parseSettings(existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {});
}

export function saveSettings(root, settings) {
  const parsed = parseSettings(settings);
  const path = join(root, SETTINGS_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed, null, 2)}\n`);
  return parsed;
}
