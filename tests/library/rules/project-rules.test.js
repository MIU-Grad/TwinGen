// Guards for the always-on rules in Claude.md §3 that can be checked by reading the source.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
// The prototype's folders, where they live in TwinGen.
const LIB = 'src/station/library';
const DIRS = { lib: LIB, compiler: 'src/compiler', agents: 'agent', app: 'src/agent-ui', spec: 'src/spec', server: 'agent/server', scripts: 'scripts', generated: 'src/station/generated' };
const dirsOf = (names) => names.map((name) => DIRS[name]);

function sourceFiles(dir) {
  const abs = join(ROOT, dir);
  let out = [];
  for (const name of readdirSync(abs)) {
    const path = join(abs, name);
    if (statSync(path).isDirectory()) out = out.concat(sourceFiles(join(dir, name)));
    else if (/\.(js|mjs)$/.test(name)) out.push(join(dir, name));
  }
  return out;
}

describe('rule 6: generic code', () => {
  it('only lib/components/** and lib/basics/** mention a catalog component by name', async () => {
    const { registry } = await import('../../../src/station/library/components/index.js');
    // `composite` and `genericMachine` are IR keywords (Claude.md §6.5: equipment is a catalog type,
    // a composite or a genericMachine), registered as components so everything plays them; the
    // schema and agents may name them.
    const IR_KEYWORDS = ['composite', 'genericMachine'];
    // TwinGen's spec format (src/spec/station-spec.schema.json) predates the merge and owns some of
    // the same words (an interface kind 'beltConveyor', the 'stackLight' section): those are the
    // spec's vocabulary, not catalog references.
    const specWords = new Set(JSON.stringify(JSON.parse(readFileSync(join(ROOT, 'src/spec/station-spec.schema.json'), 'utf8'))).match(/[A-Za-z]+/g));
    const types = registry.components().map((d) => d.type).filter((t) => !IR_KEYWORDS.includes(t) && !specWords.has(t));
    const files = dirsOf(['lib', 'compiler', 'agents', 'app', 'server'])
      .filter((dir) => { try { return statSync(join(ROOT, dir)).isDirectory(); } catch { return false; } })
      .flatMap(sourceFiles)
      .filter((file) => !/^src\/station\/library\/(components|basics)\//.test(file.replace(/\\/g, '/')))
      // Archived prototype code and recorded answers are data, not generic code.
      .filter((file) => !/(fixtures|rehearsals)\//.test(file));
    const offenders = [];
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const type of types) if (new RegExp(`\\b${type}\\b`).test(text)) offenders.push(`${file}: ${type}`);
    }
    expect(offenders).toEqual([]);
  });
});

describe('rule 5: deterministic behaviour', () => {
  it('no Math.random anywhere in the library, compiler, agents, app or compiled lines', () => {
    const offenders = dirsOf(['lib', 'compiler', 'agents', 'app', 'generated'])
      .filter((dir) => { try { return statSync(join(ROOT, dir)).isDirectory(); } catch { return false; } })
      .flatMap(sourceFiles)
      .filter((file) => /Math\s*\.\s*random/.test(readFileSync(join(ROOT, file), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('source hygiene', () => {
  // A binding imported twice is a SyntaxError in the browser, but Vitest's transform lets it
  // through (it happened once in Phase 4 step 5). Caught here instead.
  it('no module imports the same binding twice', () => {
    const offenders = [];
    const dirs = dirsOf(['lib', 'compiler', 'agents', 'app', 'server', 'generated'])
      .filter((dir) => { try { return statSync(join(ROOT, dir)).isDirectory(); } catch { return false; } });
    for (const file of dirs.flatMap(sourceFiles)) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      const seen = new Set();
      for (const m of text.matchAll(/^import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\}|(\w+))[^;]*from\s+['"][^'"]+['"];?/gm)) {
        const names = m[1] ? [m[1]] : m[3] ? [m[3]] : m[2].split(',').map((n) => n.trim().split(/\s+as\s+/).pop()).filter(Boolean);
        for (const name of names) {
          if (seen.has(name)) offenders.push(`${file}: ${name}`);
          seen.add(name);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
