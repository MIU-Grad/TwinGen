/*
 * Where Claude Code is on this machine, and a clean environment to run it in (D45 C). The other
 * roles run it in the sandbox; the part editor calls it directly, as a model with no tools.
 *
 *   findClaude()   → the command or its full path, or null
 *   claudeEnv()    → the environment for it: the user's own sign-in (the subscription), without an
 *                    API key or another provider's address that would bill somewhere else
 *
 * TWINGEN_CLAUDE=<path> names it when it is somewhere else.
 */
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';
// A real program only: Node won't start a .cmd or .ps1 shim without a shell.
const EXE = WINDOWS ? 'claude.exe' : 'claude';

/** Newest first: 'anthropic.claude-code-2.1.347-win32-x64' before '…-2.1.98-…'. */
const byVersion = (a, b) => b.localeCompare(a, 'en', { numeric: true });

/** The copy inside the VS Code extension, which is signed in with the same account. */
function fromEditors(home) {
  return ['.vscode', '.vscode-insiders', '.cursor'].flatMap((editor) => {
    const folder = path.join(home, editor, 'extensions');
    if (!existsSync(folder)) return [];
    return readdirSync(folder).filter((name) => name.startsWith('anthropic.claude-code-')).sort(byVersion)
      .map((name) => path.join(folder, name, 'resources/native-binary', EXE));
  });
}

export function findClaude({ env = process.env, home = os.homedir() } = {}) {
  if (env.TWINGEN_CLAUDE) return existsSync(env.TWINGEN_CLAUDE) ? env.TWINGEN_CLAUDE : null;
  const onPath = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean).map((folder) => path.join(folder, EXE));
  return [...onPath, path.join(home, '.local/bin', EXE), ...fromEditors(home)].find((file) => existsSync(file)) ?? null;
}

const KEPT = new Set(['CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CONFIG_DIR']);

export function claudeEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => KEPT.has(key.toUpperCase()) || !/^(CLAUDE|ANTHROPIC_)/i.test(key)));
}
