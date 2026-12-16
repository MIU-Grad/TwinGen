/*
 * Starts check-edit.mjs as its own process: no environment, read-only access to this repository,
 * no child processes, and a time limit (an edit with an endless loop must not hang the server).
 *
 *   runSceneCheck(input, { onStart }) → { problems, also, changed, … }
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const TIMEOUT_MS = 180_000;
// A replaced part is looked at far more closely (check-replace.mjs), on a computer that may be busy.
const REPLACE_TIMEOUT_MS = 480_000;
// Node 20's name for it, until 22.13.
const [MAJOR, MINOR] = process.versions.node.split('.').map(Number);
const PERMISSION = MAJOR > 22 || (MAJOR === 22 && MINOR >= 13) ? '--permission' : '--experimental-permission';

export function runSceneCheck(input, { onStart = () => {}, read = [REPO], timeoutMs = input.mode === 'replace' ? REPLACE_TIMEOUT_MS : TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '--no-warnings',
      PERMISSION,
      ...read.map((folder) => `--allow-fs-read=${path.join(folder, '*')}`),
      path.join(HERE, 'check-edit.mjs'),
    ];
    const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
    const child = spawn(process.execPath, args, { cwd: REPO, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    onStart(child);
    let stdout = '';
    let stderr = '';
    let late = false;
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', () => {
      clearTimeout(timer);
      if (late) {
        resolve({ problems: [`The line doesn't finish its run any more (stopped after ${timeoutMs / 1000} s of checking)`], also: [], changed: 0 });
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim().split('\n').at(-1)));
      } catch {
        reject(new Error(`The scene check failed: ${stderr.trim().split('\n').slice(0, 6).join(' ').slice(0, 500) || 'no answer'}`));
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
