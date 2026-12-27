import test from 'node:test';
import assert from 'node:assert/strict';
import { local, keyOf } from '../scripts/local.js';
import { today, prevMonth, lastDay } from '../worker/dates.js';
import { closePreviousMonth } from '../worker/coins.js';
import { incoming } from '../worker/telegram.js';

const D = today(), M = D.slice(0, 7), PM = prevMonth(M), stops = [];
test.after(() => Promise.all(stops.map(f => f())));
async function setup() {
  const { db, call, stop } = await local(); stops.push(stop);
  const client = () => {
    let token = '';
    return async (method, url, body) => {
      const r = await call(method, url, body, token), j = await r.json();
      if (j.token) token = j.token;
      return { code: r.status, body: j, headers: r.headers };
    };
  };
  const a = client();
  await a('POST', '/api/setup', { code: 'kod', name: 'Admin', login: 'admin', key: keyOf('admin') });
  const t = (await a('POST', '/api/teachers', { name: 'Ustoz', login: 'ustoz', key: keyOf('ustoz') })).body.id;
  const g1 = (await a('POST', '/api/groups', { name: 'G1', days: [1, 3], time: '15:00' })).body.id;
  const g2 = (await a('POST', '/api/groups', { name: 'G2', teacher_id: t })).body.id;
  const s1 = (await a('POST', '/api/students', { first_name: 'Ali', group_id: g1, fee: 100 })).body.id;
  const s2 = (await a('POST', '/api/students', { first_name: 'Vali', group_id: g2, fee: 100 })).body.id;
  const u = client();
  await u('POST', '/api/login', { login: 'ustoz', key: keyOf('ustoz') });
  const coins = async (s, m = M) => (await a('GET', `/api/students/${s}/coins?month=${m}`)).body.reduce((x, c) => x + c.n, 0);
  return { db, call, client, a, u, t, g1, g2, s1, s2, coins };
}

test('kirmagan odam hech narsa koʻra olmaydi, oʻrnatish faqat bir marta va kod bilan', async () => {
  const { client } = await setup(), x = client();
  for (const p of ['students', 'groups', 'home', 'teachers', 'rules', `payments?month=${M}`]) assert.equal((await x('GET', '/api/' + p)).code, 401, p);
  assert.equal((await x('POST', '/api/setup', { code: 'kod', name: 'X', login: 'x', key: keyOf('x') })).code, 403);
  const e = await local(); stops.push(e.stop);
  assert.equal((await e.call('POST', '/api/setup', { code: 'xato', name: 'X', login: 'x', key: keyOf('x') })).status, 403);
});

test('ustoz faqat oʻz guruhini koʻradi va oʻzgartiradi', async () => {
  const { a, u, g1, g2, s1, s2 } = await setup();
  assert.deepEqual((await u('GET', '/api/groups')).body.map(g => g.id), [g2]);
  assert.deepEqual((await u('GET', '/api/students')).body.map(s => s.id), [s2]);
  assert.deepEqual((await u('GET', `/api/ranking?month=${M}`)).body.map(s => s.id), [s2]);
  assert.deepEqual((await u('GET', `/api/payments?month=${M}`)).body.map(s => s.id), [s2]);
  const pay = (await a('POST', '/api/payments', { student_id: s1, month: M, amount: 10 }), (await a('GET', `/api/payments?month=${M}`)).body.find(s => s.id === s1).payments[0].id);
  const denied = [['GET', `/api/day?group=${g1}&day=${D}`], ['GET', `/api/register?group=${g1}&month=${M}`], ['PUT', '/api/attendance', { student_id: s1, day: D, status: 'k' }],
    ['PUT', '/api/activity', { student_id: s1, day: D, value: 'ha' }], ['POST', '/api/coins', { student_id: s1, n: 5 }], ['POST', '/api/payments', { student_id: s1, month: M, amount: 5 }],
    ['DELETE', '/api/payments/' + pay], ['GET', `/api/students/${s1}/coins?month=${M}`], ['POST', `/api/students/${s1}/archive`, { archived: true }],
    ['PUT', '/api/students/' + s2, { first_name: 'Vali', group_id: g1 }]];
  for (const r of denied) assert.equal((await u(...r)).code, 404, r[0] + r[1]);
  for (const r of [['GET', '/api/teachers'], ['POST', '/api/groups', { name: 'Z' }], ['PUT', '/api/rules', {}], ['POST', '/api/teachers', {}]]) assert.equal((await u(...r)).code, 403, r[1]);
});

test('davomat tangasi belgiga ergashadi, kelmasa faollik oʻchadi', async () => {
  const { a, s1, coins } = await setup();
  const att = status => a('PUT', '/api/attendance', { student_id: s1, day: D, status });
  await att('k'); assert.equal(await coins(s1), 5);
  await a('PUT', '/api/activity', { student_id: s1, day: D, value: 'ha' }); assert.equal(await coins(s1), 8);
  await att('l'); assert.equal(await coins(s1), 6);
  await att('y'); assert.equal(await coins(s1), -5);
  assert.equal((await a('PUT', '/api/activity', { student_id: s1, day: D, value: 'ha' })).code, 400);
  await att(null); assert.equal(await coins(s1), 0);
  assert.equal((await a('PUT', '/api/attendance', { student_id: s1, day: '2999-01-01', status: 'k' })).code, 400);
});

test('toʻlov tangasi: vaqtida, kechikkan, oʻchirilgan', async () => {
  const { a, s1, coins } = await setup();
  await a('POST', '/api/payments', { student_id: s1, month: M, amount: 60 }); assert.equal(await coins(s1), 0);
  await a('POST', '/api/payments', { student_id: s1, month: M, amount: 40 }); assert.equal(await coins(s1), 40);
  const p = (await a('GET', `/api/payments?month=${M}`)).body.find(s => s.id === s1);
  assert.equal(p.paid, 100);
  await a('DELETE', '/api/payments/' + p.payments[0].id); assert.equal(await coins(s1), 0);
  await a('POST', '/api/payments', { student_id: s1, month: PM, amount: 100 });
  assert.equal(await coins(s1, PM), -40); assert.equal(await coins(s1), 0);
});

test('oʻtgan oyni yopish: qatnashgan va toʻlamaganga jarima, takror ishlasa ham bitta', async () => {
  const { db, a, s1, s2, coins } = await setup();
  await a('PUT', '/api/attendance', { student_id: s1, day: lastDay(PM), status: 'k' });
  await closePreviousMonth(db); await closePreviousMonth(db);
  assert.equal(await coins(s1, PM), 5 - 40); assert.equal(await coins(s2, PM), 0);
});

test('«Qolganlar keldi» faqat belgilanmaganlarga tegadi', async () => {
  const { a, u, g1, s1, coins } = await setup();
  const s3 = (await a('POST', '/api/students', { first_name: 'Guli', group_id: g1 })).body.id;
  await a('PUT', '/api/attendance', { student_id: s1, day: D, status: 'y' });
  assert.equal((await u('POST', '/api/attendance/rest', { group_id: g1, day: D })).code, 404);
  for (let i = 0; i < 2; i++) await a('POST', '/api/attendance/rest', { group_id: g1, day: D });
  assert.equal(await coins(s1), -5); assert.equal(await coins(s3), 5);
});

test('parol: saqlanishi, taxminga qarshi himoya, oʻchirilgan ustoz chiqib ketadi', async () => {
  const { db, a, u, t, client } = await setup(), x = client();
  const dump = JSON.stringify([(await db.prepare('SELECT * FROM teachers').all()).results, (await db.prepare('SELECT * FROM sessions').all()).results]);
  assert.ok(!dump.includes(keyOf('admin')));
  assert.equal((await client()('POST', '/api/login', { login: 'ADMIN', key: keyOf('admin') })).code, 200);
  assert.equal((await u('GET', '/api/groups')).code, 200);
  await a('PATCH', '/api/teachers/' + t, { active: false });
  assert.equal((await u('GET', '/api/groups')).code, 401);
  for (let i = 0; i < 8; i++) assert.equal((await x('POST', '/api/login', { login: 'admin', key: keyOf('xato') })).code, 401);
  assert.equal((await x('POST', '/api/login', { login: 'admin', key: keyOf('admin') })).code, 429);
});

test('parol almashsa, eski kirishlar yopiladi; CORS faqat sayt manzili', async () => {
  const { client } = await setup(), p = client(), o = client();
  for (const c of [p, o]) await c('POST', '/api/login', { login: 'admin', key: keyOf('admin') });
  assert.equal((await p('POST', '/api/password', { old: keyOf('xato'), key: keyOf('yangi') })).code, 403);
  assert.equal((await p('POST', '/api/password', { old: keyOf('admin'), key: keyOf('yangi') })).code, 200);
  assert.equal((await o('GET', '/api/groups')).code, 401);
  const r = await p('GET', '/api/groups');
  assert.equal(r.code, 200); assert.equal(r.headers.get('access-control-allow-origin'), 'https://sayt.test');
});

test('jurnal: maksimal baho, CW/HW chegarasi, dars raqami va ruxsat', async () => {
  const { a, u, g1, s1 } = await setup();
  const grade = (score, c = a, kind = 'cw') => c('PUT', '/api/grade', { student_id: s1, day: D, kind, score });
  const lesson = (body, c = a) => c('PUT', '/api/lesson', { group_id: g1, day: D, ...body });
  assert.equal((await grade(5)).code, 400);
  assert.equal((await lesson({ cw: '1.3', cw_max: 10, num: 16 })).code, 200);
  assert.equal((await grade(11)).code, 400);
  assert.equal((await grade(-1)).code, 400);
  assert.equal((await grade(1, a, 'hw')).code, 400);
  assert.equal((await grade(8)).code, 200);
  assert.equal((await lesson({ cw_max: 7 })).code, 400);
  assert.equal((await lesson({ cw_max: '' })).code, 400);
  assert.equal((await lesson({ cw_max: 0 })).code, 400);
  assert.equal((await grade(3, u)).code, 404);
  assert.equal((await lesson({ cw_max: 10 }, u)).code, 404);
  let r = (await a('GET', `/api/register?group=${g1}&month=${M}`)).body;
  assert.equal(r.students[0].cw[D], 8); assert.equal(r.lessons[D].num, 16); assert.equal(r.lessons[D].cw, '1.3');
  const next = lastDay(M), nm = new Date(Date.parse(next + 'T00:00:00Z') + 864e5).toISOString().slice(0, 7);
  assert.equal((await a('GET', `/api/register?group=${g1}&month=${nm}`)).body.base, 16);
  assert.equal((await grade(null)).code, 200);
  r = (await a('GET', `/api/register?group=${g1}&month=${M}`)).body;
  assert.equal(r.students[0].cw[D], undefined);
});

test('dars jadvali: sanadan boshlab amal qiladi, eski sanalar oʻzgarmaydi', async () => {
  const { a, u, g1, g2 } = await setup();
  const put = (body, c = a) => c('PUT', '/api/schedule', { group_id: g1, ...body });
  assert.equal((await put({ from: '2026-02-30', days: [1] })).code, 400);
  assert.equal((await put({ from: '2026-01-01', days: [] })).code, 400);
  assert.equal((await put({ from: '2026-01-01', days: [0] })).code, 400);
  assert.equal((await put({ from: '2026-01-01', days: [1] }, u)).code, 404);
  assert.equal((await u('PUT', '/api/schedule', { group_id: g2, from: D, days: [6] })).code, 200);
  assert.equal((await put({ from: '2026-01-12', days: [2, 4] })).code, 200);
  const days = (await a('GET', `/api/register?group=${g1}&month=2026-01`)).body.days.map(d => new Date(d).getUTCDay() + ':' + d.slice(8));
  assert.deepEqual(days.filter(x => x.split(':')[1] < '12').map(x => x[0]), ['1', '3']);
  assert.ok(days.filter(x => x.split(':')[1] >= '12').every(x => x[0] === '2' || x[0] === '4'));
  // administrator guruhni tahrirlasa, jadval tarixi saqlanadi
  await a('PUT', '/api/groups/' + g1, { name: 'G1', days: [5] });
  const g = (await a('GET', '/api/groups')).body.find(x => x.id === g1);
  assert.deepEqual([g.base, g.days, g.plan.length], [[1, 3], [2, 4], 1]);
  assert.equal((await put({ from: '2026-01-05', days: [6] })).code, 200);
  assert.deepEqual((await a('GET', '/api/groups')).body.find(x => x.id === g1).plan.map(p => p.from), ['2026-01-05']);
});

test('telegram: ulash, ota-ona, yakun, xabar, vazifa va hisobot', async () => {
  const sent = [];
  const outbound = async req => {
    const method = req.url.split('/').pop(), form = (req.headers.get('Content-Type') || '').startsWith('multipart/');
    const body = form ? Object.fromEntries(await req.formData()) : await req.json().catch(() => ({}));
    sent.push({ method, body });
    return Response.json({ ok: true, result: { username: 'sinov_bot', ...(method === 'sendDocument' && { document: { file_id: 'F1' } }) } });
  };
  const { call, stop, db } = await local({ outbound }); stops.push(stop);
  let token = '';
  const a = async (method, url, body, headers) => {
    const r = await call(method, url, body, token), j = await r.json();
    if (j.token) token = j.token;
    return { code: r.status, body: j };
  };
  await a('POST', '/api/setup', { code: 'kod', name: 'Admin', login: 'admin', key: keyOf('admin') });
  const g = (await a('POST', '/api/groups', { name: 'G1', days: [0, 1, 2, 3, 4, 5, 6] })).body.id;
  const s = (await a('POST', '/api/students', { first_name: 'Ali', group_id: g, fee: 100 })).body.id;
  await a('PUT', '/api/attendance', { student_id: s, day: D, status: 'k' });
  assert.equal((await a('POST', '/api/message', { to: 'all', text: 'x' })).code, 400);
  assert.equal((await a('POST', '/api/tg/hook', {})).code, 403);
  const t = '123:' + 'a'.repeat(35);
  assert.equal((await a('PUT', '/api/tg', { token: t })).body.bot, 'sinov_bot');
  const secret = sent.find(x => x.method === 'setWebhook').body.secret_token;
  const code = (await a('GET', `/api/parents?group=${g}`)).body[0].code;
  const real = globalThis.fetch; globalThis.fetch = async () => Response.json({ ok: true });
  try { await incoming(db, { token: t }, { message: { chat: { id: 1, type: 'private' }, text: '/start p_' + code, from: { first_name: 'Ota' } } }); }
  finally { globalThis.fetch = real; }
  assert.ok(code && secret);
  const sum = (await a('GET', `/api/summary?group=${g}&day=${D}&kind=day`)).body[0];
  assert.match(sum.text, /oʻz vaqtida keldi/);
  assert.equal(sum.parents, 1);
  assert.equal((await a('POST', '/api/summary', { group: g, day: D, kind: 'week' })).body.sent, 1);
  assert.equal((await a('POST', '/api/message', { to: 'debt', text: '{ism}: {qarz}' })).body.sent, 1);
  assert.equal(sent.at(-1).body.text, 'Ali: 100 soʻm');
  assert.equal((await a('POST', '/api/homework', { group_id: g, text: '1-misol', due: D })).body.sent, 1);
  assert.equal((await a('GET', `/api/homework?group=${g}`)).body.length, 1);
  const r = (await a('GET', `/api/report?group=${g}&month=${M}`)).body[0];
  assert.deepEqual([r.k, r.y, r.cw, r.paid], [1, 0, null, 0]);
});

test('ish reja: faqat oʻz guruhi, mavzu yakunda koʻrinadi', async () => {
  const { a, u, g1, s1 } = await setup();
  assert.equal((await u('PUT', '/api/plan', { group_id: g1, items: [] })).code, 404);
  assert.equal((await a('PUT', '/api/plan', { group_id: g1, items: [{ t: ' ' }] })).code, 400);
  assert.equal((await a('PUT', '/api/plan', { group_id: g1, items: [{ t: 'Kasrlar', d: D }, { t: 'Foiz', d: 'x' }] })).code, 200);
  assert.deepEqual((await a('GET', '/api/plan?group=' + g1)).body, [{ t: 'Kasrlar', d: D }, { t: 'Foiz', d: '' }]);
  await a('PUT', '/api/attendance', { student_id: s1, day: D, status: 'k' });
  const text = (await a('GET', `/api/summary?group=${g1}&day=${D}&kind=day`)).body[0].text;
  assert.match(text, /mavzu: Kasrlar/);
  assert.match(text, /qoldiq 100 soʻm/);
});
