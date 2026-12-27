// Oʻylab topilgan maʼlumot bilan namoyish: npm run demo
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pbkdf2Sync } from 'node:crypto';
import { extname } from 'node:path';
import { local } from './local.js';
import { today, weekday } from '../worker/dates.js';
const PORT = +(process.env.PORT || 3000), API = PORT + 1, SITE = `http://127.0.0.1:${PORT}`;
const key = login => pbkdf2Sync('demo-parol', 'firdavsmath:' + login, 600000, 32, 'sha256').toString('hex');
const { call, ready } = await local({ port: API, origin: SITE }); await ready;
let token; const post = async (m, u, b) => { const r = await call(m, '/api/' + u, b, token), j = await r.json(); if (!r.ok) throw new Error(u + ': ' + j.error); return j; };
token = (await post('POST', 'setup', { code: 'kod', name: 'Demo Administrator', login: 'admin', key: key('admin') })).token;
const t = (await post('POST', 'teachers', { name: 'Demo Ustoz', login: 'ustoz', key: key('ustoz') })).id;
const D = today(), M = D.slice(0, 7), w = weekday(D), G = [];
for (const g of [['Matematika 1', null, [0, 2, 4], '09:00'], ['Matematika 2', t, [0, 3], '15:00'], ['Matematika 3', t, [1, 5], '14:00']]) {
  const days = g[2].map(x => (x + w) % 7); G.push({ days, id: (await post('POST', 'groups', { name: g[0], teacher_id: g[1], days, time: g[3] })).id }); }
const N = ['Karimov Aziz', 'Tosheva Malika', 'Rahimov Bekzod', 'Yusupova Dilnoza', 'Aliyev Jasur', 'Qodirova Sevinch', 'Ergashev Sardor', 'Nazarova Madina', 'Umarov Temur', 'Sobirova Zilola', 'Hamidov Otabek', 'Ismoilova Nigora', 'Saidov Shohruh', 'Mirzayeva Lola'];
for (const [i, n] of N.entries()) {
  const [last_name, first_name] = n.split(' '), g = G[i < 6 ? 0 : i < 11 ? 1 : 2];
  const { id } = await post('POST', 'students', { last_name, first_name, group_id: g.id, fee: 300000, joined: M + '-01' });
  for (let x = 1; x <= +D.slice(8); x++) { const day = `${M}-${String(x).padStart(2, '0')}`; if (!g.days.includes(weekday(day)) || (day === D && i > 2)) continue;
    const status = 'kkklkkykvk'[(id * 7 + x * 3) % 10]; await post('PUT', 'attendance', { student_id: id, day, status });
    if (status !== 'y' && (id + x) % 3) await post('PUT', 'activity', { student_id: id, day, value: 'ha' }); }
  if (id % 4) await post('POST', 'payments', { student_id: id, month: M, amount: id % 5 ? 300000 : 150000 });
}
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
createServer(async (q, r) => {
  const f = q.url.split('?')[0].slice(1) || 'index.html';
  if (!/^[a-z]+\.(html|js|css|svg)$/.test(f)) return r.writeHead(404).end();
  const b = f === 'config.js' ? `export const API = 'http://127.0.0.1:${API}';` : await readFile(new URL('../docs/' + f, import.meta.url)).catch(() => null);
  b ? r.writeHead(200, { 'Content-Type': TYPE[extname(f)] + '; charset=utf-8' }).end(b) : r.writeHead(404).end();
}).listen(PORT, '127.0.0.1', () => console.log(`Namoyish: ${SITE}  (login: admin yoki ustoz, parol: demo-parol)`));
