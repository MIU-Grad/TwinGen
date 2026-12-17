/*
 * Serves a workbench (bench.mjs) to Claude Code on this computer, as an MCP server over HTTP: only
 * on 127.0.0.1, on a free port, under an address nobody else knows, and only while a call runs.
 *
 *   const server = await serveBench(bench);   server.config → for --mcp-config; server.close()
 */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const MAX_BODY = 4_000_000;
export const BENCH = 'bench';

async function answer(bench, { method, params }) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: BENCH, version: '1' } };
  if (method === 'tools/list') return { tools: bench.tools };
  if (method === 'tools/call') return { content: await bench.use(params?.name, params?.arguments) };
  if (method === 'ping') return {};
  return null;
}

export async function serveBench(bench) {
  const address = `/${randomUUID()}`;
  const server = createServer((request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(body && JSON.stringify(body));
    };
    if (request.url !== address) return reply(404);
    if (request.method !== 'POST') return reply(405);
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) request.destroy();
      else chunks.push(chunk);
    });
    request.on('end', async () => {
      let message;
      try {
        message = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reply(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } });
      }
      if (message.id === undefined) return reply(202);
      try {
        const result = await answer(bench, message);
        return reply(200, { jsonrpc: '2.0', id: message.id, ...(result ? { result } : { error: { code: -32601, message: `No method ${message.method}` } }) });
      } catch (error) {
        return reply(200, { jsonrpc: '2.0', id: message.id, error: { code: -32000, message: error.message } });
      }
    });
    return undefined;
  });
  // A test of the whole line takes longer than Node's default patience.
  server.requestTimeout = 0;
  server.timeout = 0;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    config: { mcpServers: { [BENCH]: { type: 'http', url: `http://127.0.0.1:${server.address().port}${address}` } } },
    close() {
      server.close();
      server.closeAllConnections();
    },
  };
}
