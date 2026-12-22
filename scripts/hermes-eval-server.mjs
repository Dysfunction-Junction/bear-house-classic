#!/usr/bin/env node
// Local HTTP server for api/chat.ts (Hermes eval harness).
//
// Bundles api/chat.ts with esbuild (same settings as scripts/check-api.mjs)
// and serves its Web Fetch handler on 127.0.0.1 so `npm run eval:hermes` can
// exercise the exact route locally without `vercel dev` or cloud side effects.
//
// Loads .env.local directly (never .vercel/.env.production.local) and overrides
// matching machine env vars so stale system keys cannot hijack provider routing.
// Never logs Authorization headers, API keys, or tokens.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_LOCAL_PATH = path.join(ROOT, '.env.local');
const OUTFILE = path.join(ROOT, 'node_modules', '.cache', 'hermes-eval', 'chat.mjs');

function parsePort(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port' && argv[i + 1]) {
      const p = Number(argv[i + 1]);
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error(`Invalid port: ${argv[i + 1]}`);
      return p;
    }
  }
  const envPort = Number(process.env.HERMES_EVAL_PORT || 8795);
  return Number.isInteger(envPort) && envPort > 0 ? envPort : 8795;
}

function loadEnvLocal() {
  if (!fs.existsSync(ENV_LOCAL_PATH)) {
    throw new Error(`Missing required env file: ${path.relative(ROOT, ENV_LOCAL_PATH)}`);
  }
  const parsed = {};
  for (const line of fs.readFileSync(ENV_LOCAL_PATH, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    parsed[match[1]] = value;
  }
  for (const [k, v] of Object.entries(parsed)) {
    process.env[k] = v;
  }
  for (const providerKey of ['ANTHROPIC_API_KEY', 'OPENROUTER_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY']) {
    if (!Object.prototype.hasOwnProperty.call(parsed, providerKey)) {
      delete process.env[providerKey];
    }
  }
  return Object.keys(parsed).length;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

async function main() {
  const port = parsePort(process.argv.slice(2));
  const envCount = loadEnvLocal();

  await build({
    entryPoints: ['./api/chat.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    outfile: OUTFILE,
    logLevel: 'error',
  });

  const mod = await import(`${pathToFileURL(OUTFILE).href}?t=${Date.now()}`);
  const handler = mod.default;
  if (typeof handler !== 'function') {
    throw new Error('api/chat.ts bundle did not export a default handler function');
  }

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (req.method === 'GET' && urlObj.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (urlObj.pathname !== '/api/chat') {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value === undefined) continue;
        if (Array.isArray(value)) {
          for (const v of value) headers.append(key, v);
        } else {
          headers.set(key, value);
        }
      }
      const method = req.method || 'GET';
      const body = method === 'GET' || method === 'HEAD' ? undefined : await readBody(req);
      const webReq = new Request(urlObj.toString(), { method, headers, body });
      const webRes = await handler(webReq);

      const outHeaders = {};
      webRes.headers.forEach((value, key) => {
        outHeaders[key] = value;
      });
      const payload = Buffer.from(await webRes.arrayBuffer());
      res.writeHead(webRes.status, outHeaders);
      res.end(payload);
    } catch (err) {
      console.error('[hermes-eval:serve] handler error:', err?.message || err);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Local eval server error' }));
      }
    }
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[hermes-eval:serve] listening on http://127.0.0.1:${port} (loaded ${envCount} keys from .env.local; gemini=${!!process.env.GEMINI_API_KEY}, anthropic=${!!process.env.ANTHROPIC_API_KEY})`);
  });

  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[hermes-eval:serve] fatal:', err?.message || err);
  process.exit(1);
});
