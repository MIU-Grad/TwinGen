/*
 * A Node loader hook: lets plain Node import a .json file the way Vite does (without
 * `with { type: 'json' }`), so the spec writer's scripts can use src/spec/validateSpec.js as is.
 * Registered by register-json.mjs: node --import ./agent/spec-writer/register-json.mjs <script>
 */
export async function load(url, context, nextLoad) {
  if (url.endsWith('.json') && context.importAttributes?.type !== 'json') {
    return nextLoad(url, { ...context, importAttributes: { ...context.importAttributes, type: 'json' } });
  }
  return nextLoad(url, context);
}
