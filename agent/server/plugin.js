// The Vite dev plugin that serves the agent API under /api/* (npm run dev only). The keys are read
// from .env here, on the server, and never reach the page. Nothing under src/ imports agent/.
import { loadEnv } from 'vite';
import { createApi } from './api.js';
import { extractionRoutes } from '../extraction/routes.js';
import { RUN_ROUTES } from '../orchestrator/paths.js';

const MAX_BODY = 1_000_000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) reject(Object.assign(new Error('request body is too large'), { status: 413 }));
      else chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text ? JSON.parse(text) : null);
      } catch {
        reject(Object.assign(new Error('the request body is not JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function agentApi({ root }) {
  return {
    name: 'twingen-agent-api',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, root, ['ANTHROPIC_', 'OPENAI_']);
      // The run routes load the Builder and the library through Vite SSR, on their first call.
      let runs = null;
      const runRoute = (method, path) => [method, path, async (body, query, ctx) => {
        runs ??= (await server.ssrLoadModule('/agent/orchestrator/routes.js')).runRoutes();
        return runs.find(([m, p]) => m === method && p === path)[2](body, query, ctx);
      }];
      const api = createApi({ root, env, extraRoutes: [...extractionRoutes(), ...RUN_ROUTES.map(([m, p]) => runRoute(m, p))] });
      server.middlewares.use('/api', async (req, res) => {
        let result;
        try {
          const body = req.method === 'GET' ? null : await readBody(req);
          result = await api.handle(req.method, `/api${req.url}`, body);
        } catch (error) {
          result = { status: error.status ?? 500, json: { error: error.message } };
        }
        res.statusCode = result.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(result.json));
      });
    },
  };
}
