// The Scene crew's checks, as the agent uses them (Node). The deterministic checks themselves live in
// src/verify/library/ (they run in the browser too, and src/verify/LibraryChecks.js puts them in
// TwinGen's report format); here they are joined with the Node-only compiled-files check.
//
//   review(registry, factory, { geometry, play })     every check that runs without files (sync)
//   reviewAll(registry, factory, { root, … })          review() + compiled files import and build (async)
//   critique(…)                                        the text critic: the Visual reviewer's hidden helper
//                                                      (coming soon in the crew; never on by default)
import { review, finish, formatFindings, edgeFindings, stationOps, opPathFromMessage } from '../../src/verify/library/deterministic.js';
import { reviewCompiled } from './compiled.js';

export { review, formatFindings, edgeFindings, stationOps, opPathFromMessage };

export async function reviewAll(registry, data, { compiled = true, root, importModule, source, ...options } = {}) {
  const result = review(registry, data, options);
  // Compiled files only for a line the data checks could plan (its timing is known); a line with
  // errors at run time (play) still compiles, and its files are still worth checking.
  if (!compiled || !result.timing) return result;
  const more = await reviewCompiled(registry, data, { root, importModule, source });
  return finish([...result.findings, ...more], result.timing);
}
