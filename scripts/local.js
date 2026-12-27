// Cloudflare muhitining kompyuterdagi nusxasi (test va namoyish uchun)
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const W = fileURLToPath(new URL('../worker/', import.meta.url));
export const keyOf = s => createHash('sha256').update(s).digest('hex');

export async function local({ port, origin = 'https://sayt.test', outbound } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: ['index.js', 'dates.js', 'auth.js', 'coins.js', 'telegram.js', 'messages.js'].map(f => ({ type: 'ESModule', path: W + f })), modulesRoot: W,
    compatibilityDate: '2026-12-01', d1Databases: { DB: 'firdavsmath' }, bindings: { SITE_ORIGIN: origin, SETUP_CODE: 'kod' }, ...(port && { port, host: '127.0.0.1' }), ...(outbound && { outboundService: outbound }),
  }));
  const db = await mf.getD1Database('DB');
  for (const f of readdirSync(W + 'migrations').sort())
    await db.batch(readFileSync(W + 'migrations/' + f, 'utf8').replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));
  return { db, stop: () => mf.dispose(), ready: mf.ready,
    call: (method, url, body, token) => mf.dispatchFetch('http://api' + url, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }) }, ...(body && { body: JSON.stringify(body) }) }) };
}
