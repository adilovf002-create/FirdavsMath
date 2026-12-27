import { today, weekday, isDay, isMonth, daysOn, lastDay } from './dates.js';
import { tgConfig, api as tgApi, queue, flush, incoming, morning } from './telegram.js';
import { stats, dayText, weekText } from './messages.js';
import { hashKey, checkKey, same, createSession, sha, blocked, failed } from './auth.js';
import { RULES, rules, label, markCoin, paymentCoin, closePreviousMonth } from './coins.js';

class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const str = (v, max, name) => {
  const s = String(v ?? '').trim();
  if (name && !s) throw new Bad(`${name} yozilmagan`);
  return s.slice(0, max);
};
const time = v => { const t = String(v ?? '').trim(); if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Bad('Vaqt 15:00 koʻrinishida boʻlsin'); return t; };
const key = v => { if (!/^[0-9a-f]{64}$/.test(v)) throw new Bad('Parol notoʻgʻri yuborildi. Sahifani yangilang'); return v; };
const pastDay = v => { if (!isDay(v)) throw new Bad('Sana notoʻgʻri'); if (v > today()) throw new Bad('Kelajak kuni uchun belgilab boʻlmaydi'); return v; };
const month = v => { if (!isMonth(v)) throw new Bad('Oy notoʻgʻri'); return v; };
const NAME = "trim(s.last_name || ' ' || s.first_name)";
const groupOut = g => ({ ...g, days: daysOn(g, today()), base: JSON.parse(g.days), plan: JSON.parse(g.plan || '[]'), day_times: JSON.parse(g.day_times) });

const routes = [];
/** access: 'open' — hamma, 'user' — kirgan ustoz, 'admin' — faqat administrator */
const on = (method, path, access, fn) => routes.push([method, new RegExp('^/api/' + path.replace(':id', '(\\d+)') + '$'), access, fn]);

async function context(req, env, url) {
  const db = env.DB, q = (sql, ...p) => db.prepare(sql).bind(...p);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const me = /^[0-9a-f]{64}$/.test(token) ? await q(`SELECT t.id, t.name, t.login, t.is_admin FROM sessions s JOIN teachers t ON t.id=s.teacher_id
    WHERE s.token_hash=? AND s.expires>? AND t.active=1`, await sha(token), Date.now()).first() : null;
  let body = {};
  if (req.method !== 'GET' && (req.headers.get('Content-Type') || '').startsWith('multipart/')) {
    if (!me) throw new Bad('Avval tizimga kiring', 401);
    if (Number(req.headers.get('Content-Length')) > 11e6) throw new Bad('Fayl 10 MB dan kichik boʻlsin', 413);
    body = Object.fromEntries(await req.formData());
  } else if (req.method !== 'GET') {
    const t = await req.text();
    if (t.length > 65536) throw new Bad('Soʻrov juda katta', 413);
    try { body = t ? JSON.parse(t) : {}; } catch { throw new Bad('Soʻrov notoʻgʻri'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Bad('Soʻrov notoʻgʻri');
  }
  const group = async id => {
    const g = await q('SELECT * FROM groups WHERE id=?', Number(id) || 0).first();
    if (!g || (!me.is_admin && g.teacher_id !== me.id)) throw new Bad('Guruh topilmadi', 404);
    return g;
  };
  return {
    env, db, q, me, body, token, req, origin: url.origin, query: Object.fromEntries(url.searchParams), ip: req.headers.get('CF-Connecting-IP') || 'local',
    all: async (sql, ...p) => (await q(sql, ...p).all()).results,
    group,
    student: async id => {
      const s = await q('SELECT * FROM students WHERE id=?', Number(id) || 0).first();
      if (!s) throw new Bad('Oʻquvchi topilmadi', 404);
      await group(s.group_id);
      return s;
    },
    // Oddiy ustoz faqat oʻz guruhlarini koʻradi
    scope: me?.is_admin ? '1=1' : `g.teacher_id = ${Number(me?.id) || 0}`,
  };
}
const OK = { ok: true };

/* ---------- Kirish ---------- */
const empty = async c => !await c.q('SELECT 1 x FROM teachers LIMIT 1').first();
on('GET', 'me', 'open', async c => ({ me: c.me, setup: !c.me && await empty(c), today: today() }));
const ATT = 'Juda koʻp urinish. 15 daqiqadan keyin qayta urining';
on('POST', 'setup', 'open', async c => {
  if (!await empty(c)) throw new Bad('Tizim allaqachon sozlangan', 403);
  const ip = 'ip:' + c.ip;
  if (await blocked(c.db, [[ip, 20]])) throw new Bad(ATT, 429);
  if (!c.env.SETUP_CODE || !await same(String(c.body.code ?? '').trim(), c.env.SETUP_CODE)) { await failed(c.db, [ip]); throw new Bad('Oʻrnatish kodi notoʻgʻri', 403); }
  const [salt, pass] = await hashKey(key(c.body.key));
  const r = await c.q('INSERT INTO teachers (name,login,salt,pass,is_admin) SELECT ?,?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM teachers)', str(c.body.name, 80, 'Ism'), str(c.body.login, 40, 'Login'), salt, pass).run();
  if (!r.meta.changes) throw new Bad('Tizim allaqachon sozlangan', 403);
  return { token: await createSession(c.db, r.meta.last_row_id) };
});
on('POST', 'login', 'open', async c => {
  const login = str(c.body.login, 40), ip = 'ip:' + c.ip, lk = 'login:' + login.toLowerCase();
  if (await blocked(c.db, [[ip, 20], [lk, 8]])) throw new Bad(ATT, 429);
  const t = await c.q('SELECT * FROM teachers WHERE login=? AND active=1', login).first();
  if (!await checkKey(key(c.body.key), t)) { await failed(c.db, [ip, lk]); throw new Bad('Login yoki parol notoʻgʻri', 401); }
  await c.q('DELETE FROM attempts WHERE key=?', lk).run();
  return { token: await createSession(c.db, t.id) };
});
on('POST', 'logout', 'user', async c => { await c.q('DELETE FROM sessions WHERE token_hash=?', await sha(c.token)).run(); return OK; });
on('POST', 'password', 'user', async c => {
  const lk = 'pass:' + c.me.id;
  if (await blocked(c.db, [[lk, 8]])) throw new Bad(ATT, 429);
  if (!await checkKey(key(c.body.old), await c.q('SELECT salt,pass FROM teachers WHERE id=?', c.me.id).first())) { await failed(c.db, [lk]); throw new Bad('Hozirgi parol notoʻgʻri', 403); }
  const [salt, pass] = await hashKey(key(c.body.key));
  await c.db.batch([c.q('UPDATE teachers SET salt=?, pass=? WHERE id=?', salt, pass, c.me.id), c.q('DELETE FROM sessions WHERE teacher_id=?', c.me.id)]);
  return { token: await createSession(c.db, c.me.id) };
});

/* ---------- Ustozlar ---------- */
on('GET', 'teachers', 'admin', c => c.all('SELECT id,name,login,is_admin,active FROM teachers ORDER BY active DESC, name'));
on('POST', 'teachers', 'admin', async c => {
  const [salt, pass] = await hashKey(key(c.body.key));
  const r = await c.q('INSERT INTO teachers (name,login,salt,pass,is_admin) VALUES (?,?,?,?,?)', str(c.body.name, 80, 'Ism'), str(c.body.login, 40, 'Login'), salt, pass, c.body.is_admin ? 1 : 0).run();
  return { id: r.meta.last_row_id };
});
on('PATCH', 'teachers/:id', 'admin', async (c, id) => {
  const t = await c.q('SELECT * FROM teachers WHERE id=?', id).first(), b = c.body;
  if (!t) throw new Bad('Ustoz topilmadi', 404);
  if (t.id === c.me.id) throw new Bad('Oʻzingizni bu yerda oʻzgartira olmaysiz');
  const [salt, pass] = b.key ? await hashKey(key(b.key)) : [t.salt, t.pass];
  const Q = [c.q('UPDATE teachers SET name=?, is_admin=?, active=?, salt=?, pass=? WHERE id=?', b.name === undefined ? t.name : str(b.name, 80, 'Ism'),
    b.is_admin === undefined ? t.is_admin : +!!b.is_admin, b.active === undefined ? t.active : +!!b.active, salt, pass, t.id)];
  if (b.key || b.active === false) Q.push(c.q('DELETE FROM sessions WHERE teacher_id=?', t.id));
  await c.db.batch(Q);
  return OK;
});

/* ---------- Guruhlar ---------- */
on('GET', 'groups', 'user', async c => (await c.all(`SELECT g.*, t.name teacher, (SELECT count(*) FROM students s WHERE s.group_id=g.id AND s.archived=0) n
  FROM groups g LEFT JOIN teachers t ON t.id=g.teacher_id WHERE ${c.scope} ORDER BY g.name`)).map(groupOut));
async function groupBody(c) {
  const b = c.body, days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number))], dt = {};
  if (days.some(d => !(Number.isInteger(d) && d >= 0 && d <= 6))) throw new Bad('Dars kunlari notoʻgʻri');
  for (const d of days) { const t = time(b.day_times?.[d]); if (t) dt[d] = t; }
  const teacher = b.teacher_id ? await c.q('SELECT id FROM teachers WHERE id=?', Number(b.teacher_id) || 0).first('id') : null;
  if (b.teacher_id && !teacher) throw new Bad('Ustoz topilmadi');
  return [str(b.name, 60, 'Guruh nomi'), teacher, JSON.stringify(days), time(b.time), JSON.stringify(dt)];
}
on('POST', 'groups', 'admin', async c => ({ id: (await c.q('INSERT INTO groups (name,teacher_id,days,time,day_times) VALUES (?,?,?,?,?)', ...await groupBody(c)).run()).meta.last_row_id }));
on('PUT', 'groups/:id', 'admin', async (c, id) => { await c.group(id); await c.q(`UPDATE groups SET name=?,teacher_id=?,days=CASE WHEN plan='[]' THEN ? ELSE days END,time=?,day_times=? WHERE id=?`, ...await groupBody(c), id).run(); return OK; });
on('DELETE', 'groups/:id', 'admin', async (c, id) => {
  if (await c.q('SELECT 1 x FROM students WHERE group_id=? LIMIT 1', id).first()) throw new Bad('Guruhda oʻquvchi bor (arxivdagilar ham). Avval ularni boshqa guruhga oʻtkazing');
  await c.q('DELETE FROM groups WHERE id=?', id).run();
  return OK;
});

/* ---------- Oʻquvchilar ---------- */
on('GET', 'students', 'user', c => c.all(`SELECT s.*, ${NAME} name, g.name group_name FROM students s JOIN groups g ON g.id=s.group_id WHERE s.archived=? AND ${c.scope} ORDER BY name`, c.query.archived ? 1 : 0));
async function studentBody(c) {
  const b = c.body, g = await c.group(b.group_id), fee = Math.round(Number(b.fee || 0)), joined = str(b.joined, 10);
  if (!(fee >= 0 && fee <= 1e9)) throw new Bad('Oylik toʻlov notoʻgʻri');
  if (joined && !isDay(joined)) throw new Bad('Sana notoʻgʻri');
  return [str(b.last_name, 40), str(b.first_name, 40, 'Ism'), str(b.phone, 30), g.id, fee, joined];
}
on('POST', 'students', 'user', async c => ({ id: (await c.q('INSERT INTO students (last_name,first_name,phone,group_id,fee,joined) VALUES (?,?,?,?,?,?)', ...await studentBody(c)).run()).meta.last_row_id }));
on('PUT', 'students/:id', 'user', async (c, id) => { await c.student(id); await c.q('UPDATE students SET last_name=?,first_name=?,phone=?,group_id=?,fee=?,joined=? WHERE id=?', ...await studentBody(c), id).run(); return OK; });
on('POST', 'students/:id/archive', 'user', async (c, id) => { await c.student(id); await c.q('UPDATE students SET archived=? WHERE id=?', c.body.archived ? 1 : 0, id).run(); return OK; });

/* ---------- Davomat va faollik ---------- */
on('GET', 'day', 'user', async c => {
  const g = await c.group(c.query.group), d = pastDay(c.query.day);
  return { group: groupOut(g), day: d, lesson: daysOn(g, d).includes(weekday(d)), students: await c.all(`SELECT s.id, ${NAME} name, a.status, x.value act,
      (SELECT coalesce(sum(n),0) FROM coins c WHERE c.student_id=s.id AND c.day=?1 AND substr(c.auto_key,1,2) IN ('a|','n|')) coins
    FROM students s LEFT JOIN attendance a ON a.student_id=s.id AND a.day=?1 LEFT JOIN activity x ON x.student_id=s.id AND x.day=?1
    WHERE s.group_id=?2 AND (s.archived=0 OR a.status IS NOT NULL) ORDER BY name`, d, g.id) };
});
on('PUT', 'attendance', 'user', async c => {
  const { status } = c.body, d = pastDay(c.body.day), s = await c.student(c.body.student_id);
  if (status !== null && !['k', 'l', 'v', 'y'].includes(status)) throw new Bad('Belgi notoʻgʻri');
  const r = await rules(c.db);
  await c.db.batch([
    status ? c.q('INSERT INTO attendance VALUES (?,?,?) ON CONFLICT DO UPDATE SET status=excluded.status', s.id, d, status) : c.q('DELETE FROM attendance WHERE student_id=? AND day=?', s.id, d),
    ...markCoin(c.db, r, 'a', s.id, d, status),
    ...(status === 'y' ? [c.q('DELETE FROM activity WHERE student_id=? AND day=?', s.id, d), ...markCoin(c.db, r, 'n', s.id, d, null)] : []),
  ]);
  return OK;
});
on('POST', 'attendance/rest', 'user', async c => {
  const g = await c.group(c.body.group_id), d = pastDay(c.body.day), n = (await rules(c.db)).k;
  const WHO = 'FROM students s WHERE s.group_id=?1 AND s.archived=0 AND NOT EXISTS (SELECT 1 FROM attendance WHERE student_id=s.id AND day=?2)';
  await c.db.batch([
    ...(n ? [c.q(`INSERT OR REPLACE INTO coins (student_id,n,day,auto_key,reason,created_at) SELECT s.id, ?3, ?2, 'a|' || ?2 || '|' || s.id, ?4, ?5 ${WHO}`, g.id, d, n, label('k'), Date.now())] : []),
    c.q(`INSERT INTO attendance SELECT s.id, ?2, 'k' ${WHO}`, g.id, d),
  ]);
  return OK;
});
on('PUT', 'activity', 'user', async c => {
  const { value } = c.body, d = pastDay(c.body.day), s = await c.student(c.body.student_id);
  if (value !== null && !['ha', 'yoq'].includes(value)) throw new Bad('Belgi notoʻgʻri');
  if (value && await c.q('SELECT status FROM attendance WHERE student_id=? AND day=?', s.id, d).first('status') === 'y') throw new Bad('Darsga kelmagan oʻquvchiga faollik belgilanmaydi');
  await c.db.batch([
    value ? c.q('INSERT INTO activity VALUES (?,?,?) ON CONFLICT DO UPDATE SET value=excluded.value', s.id, d, value) : c.q('DELETE FROM activity WHERE student_id=? AND day=?', s.id, d),
    ...markCoin(c.db, await rules(c.db), 'n', s.id, d, value && 'act' + value),
  ]);
  return OK;
});
/* ---------- Dars jadvali ---------- */
on('PUT', 'schedule', 'user', async c => {
  const g = await c.group(c.body.group_id), from = c.body.from;
  if (!isDay(from)) throw new Bad('Sana notoʻgʻri');
  const days = [...new Set((Array.isArray(c.body.days) ? c.body.days : []).map(Number))].sort();
  if (!days.length || days.some(d => !(Number.isInteger(d) && d >= 1 && d <= 6))) throw new Bad('Dushanbadan shanbagacha kamida bitta kunni tanlang');
  // Shu sanadan boshlab yangi jadval: undan keyingi eski oʻzgarishlar bekor boʻladi
  const plan = [...JSON.parse(g.plan).filter(p => p.from < from), { from, days }];
  await c.q('UPDATE groups SET plan=? WHERE id=?', JSON.stringify(plan), g.id).run();
  return OK;
});

/* ---------- Jurnal: davomat, CW va HW ---------- */
on('GET', 'register', 'user', async c => {
  const g = await c.group(c.query.group), m = month(c.query.month), first = m + '-01', by = {};
  const [marks, grades, rows] = await Promise.all([
    c.all('SELECT a.* FROM attendance a JOIN students s ON s.id=a.student_id WHERE s.group_id=? AND a.day LIKE ?', g.id, m + '%'),
    c.all('SELECT x.* FROM grades x JOIN students s ON s.id=x.student_id WHERE s.group_id=? AND x.day LIKE ?', g.id, m + '%'),
    c.all('SELECT day,num,cw,hw,cw_max,hw_max FROM lessons WHERE group_id=? AND day LIKE ?', g.id, m + '%')]);
  const days = new Set([...marks, ...grades, ...rows].map(x => x.day));
  for (let i = 1; i <= 31; i++) { const d = `${m}-${String(i).padStart(2, '0')}`; if (isDay(d) && d <= today() && daysOn(g, d).includes(weekday(d))) days.add(d); }
  const of = id => by[id] ??= { marks: {}, cw: {}, hw: {} };
  for (const x of marks) of(x.student_id).marks[x.day] = x.status;
  for (const x of grades) of(x.student_id)[x.kind][x.day] = x.score;
  // Oy boshigacha nechta dars oʻtilgan: oxirgi qoʻlda kiritilgan raqam + undan keyingi dars kunlari
  const set = await c.q('SELECT day,num FROM lessons WHERE group_id=? AND num IS NOT NULL AND day<? ORDER BY day DESC LIMIT 1', g.id, first).first();
  const base = (set?.num || 0) + await c.q(`SELECT count(*) n FROM (
    SELECT a.day FROM attendance a JOIN students s ON s.id=a.student_id WHERE s.group_id=?1 AND a.day>?2 AND a.day<?3
    UNION SELECT x.day FROM grades x JOIN students s ON s.id=x.student_id WHERE s.group_id=?1 AND x.day>?2 AND x.day<?3)`, g.id, set?.day || '', first).first('n');
  const L = await c.all(`SELECT s.id, ${NAME} name, s.archived FROM students s WHERE group_id=? ORDER BY name`, g.id);
  return {
    days: [...days].sort(), base, lessons: Object.fromEntries(rows.map(x => [x.day, x])),
    students: L.filter(s => !s.archived || by[s.id]).map(s => ({ ...s, ...(by[s.id] || { marks: {}, cw: {}, hw: {} }) })),
  };
});
const whole = (v, max, what) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Bad(`${what} 1 dan ${max} gacha butun son boʻlsin`);
  return n;
};
on('PUT', 'lesson', 'user', async c => {
  const g = await c.group(c.body.group_id), d = c.body.day;
  if (!isDay(d)) throw new Bad('Sana notoʻgʻri');
  const num = whole(c.body.num, 10000, 'Dars raqami'), max = {};
  for (const k of ['cw', 'hw']) {
    max[k] = whole(c.body[k + '_max'], 1000, 'Maksimal baho');
    const top = await c.q('SELECT max(x.score) n FROM grades x JOIN students s ON s.id=x.student_id WHERE s.group_id=? AND x.day=? AND x.kind=?', g.id, d, k).first('n');
    if (top !== null && (max[k] === null || max[k] < top)) throw new Bad(`${k.toUpperCase()} boʻyicha ${top} baho qoʻyilgan, maksimal qiymat undan kichik boʻlolmaydi`);
  }
  await c.q(`INSERT INTO lessons (group_id,day,num,cw,hw,cw_max,hw_max) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET num=excluded.num, cw=excluded.cw, hw=excluded.hw, cw_max=excluded.cw_max, hw_max=excluded.hw_max`,
    g.id, d, num, str(c.body.cw, 30), str(c.body.hw, 30), max.cw, max.hw).run();
  return OK;
});
on('PUT', 'grade', 'user', async c => {
  const { kind, score } = c.body, d = pastDay(c.body.day), s = await c.student(c.body.student_id);
  if (!['cw', 'hw'].includes(kind)) throw new Bad('Baho turi notoʻgʻri');
  if (score === null) { await c.q('DELETE FROM grades WHERE student_id=? AND day=? AND kind=?', s.id, d, kind).run(); return OK; }
  const l = await c.q('SELECT cw_max,hw_max FROM lessons WHERE group_id=? AND day=?', s.group_id, d).first(), max = l?.[kind + '_max'];
  if (!max) throw new Bad('Avval maksimal bahoni kiriting');
  if (!Number.isInteger(score) || score < 0 || score > max) throw new Bad(`Baho 0 dan ${max} gacha butun son boʻlsin`);
  await c.q('INSERT INTO grades VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET score=excluded.score', s.id, d, kind, score).run();
  return OK;
});

/* ---------- Tangalar ---------- */
on('GET', 'ranking', 'user', c => c.all(`SELECT s.id, ${NAME} name, g.id group_id, g.name group_name, coalesce(sum(c.n),0) coins
  FROM students s JOIN groups g ON g.id=s.group_id LEFT JOIN coins c ON c.student_id=s.id AND c.day LIKE ? WHERE s.archived=0 AND ${c.scope} GROUP BY s.id ORDER BY coins DESC, name`, month(c.query.month) + '%'));
on('GET', 'students/:id/coins', 'user', async (c, id) => { const s = await c.student(id); return c.all('SELECT id,n,day,reason,auto_key IS NULL manual FROM coins WHERE student_id=? AND day LIKE ? ORDER BY day DESC, id DESC', s.id, month(c.query.month) + '%'); });
on('POST', 'coins', 'user', async c => {
  const s = await c.student(c.body.student_id), n = Number(c.body.n);
  if (!Number.isInteger(n) || !n || Math.abs(n) > 1000) throw new Bad('Tanga soni −1000 dan 1000 gacha butun son boʻlsin');
  await c.q('INSERT INTO coins (student_id,n,day,reason,created_at) VALUES (?,?,?,?,?)', s.id, n, today(), str(c.body.reason, 120) || (n > 0 ? 'Bonus' : 'Jarima'), Date.now()).run();
  return OK;
});
on('DELETE', 'coins/:id', 'user', async (c, id) => {
  const x = await c.q('SELECT * FROM coins WHERE id=?', id).first();
  if (!x) throw new Bad('Yozuv topilmadi', 404);
  await c.student(x.student_id);
  if (x.auto_key) throw new Bad('Avtomatik tanga belgining oʻzi orqali oʻzgaradi');
  await c.q('DELETE FROM coins WHERE id=?', id).run();
  return OK;
});

/* ---------- Toʻlov ---------- */
on('GET', 'payments', 'user', async c => {
  const m = month(c.query.month), by = {};
  const [L, P] = await Promise.all([c.all(`SELECT s.id, ${NAME} name, s.fee, s.archived, g.id group_id, g.name group_name FROM students s JOIN groups g ON g.id=s.group_id WHERE ${c.scope} ORDER BY name`),
    c.all('SELECT id,student_id,amount,day FROM payments WHERE month=? ORDER BY day,id', m)]);
  for (const x of P) (by[x.student_id] ??= []).push(x);
  return L.map(s => ({ ...s, payments: by[s.id] || [], paid: (by[s.id] || []).reduce((a, x) => a + x.amount, 0) })).filter(s => !s.archived || s.paid);
});
const paid = (c, sid, m) => c.all('SELECT id,amount,day FROM payments WHERE student_id=? AND month=? ORDER BY day,id', sid, m);
on('POST', 'payments', 'user', async c => {
  const s = await c.student(c.body.student_id), m = month(c.body.month), amount = Number(c.body.amount), day = today();
  if (!Number.isInteger(amount) || amount <= 0 || amount > 1e9) throw new Bad('Summani toʻgʻri kiriting');
  await c.db.batch([c.q('INSERT INTO payments (student_id,month,amount,day,teacher_id) VALUES (?,?,?,?,?)', s.id, m, amount, day, c.me.id),
    ...await paymentCoin(c.db, s, m, [...await paid(c, s.id, m), { amount, day }])]);
  return OK;
});
on('DELETE', 'payments/:id', 'user', async (c, id) => {
  const x = await c.q('SELECT * FROM payments WHERE id=?', id).first();
  if (!x) throw new Bad('Toʻlov topilmadi', 404);
  const s = await c.student(x.student_id);
  await c.db.batch([c.q('DELETE FROM payments WHERE id=?', x.id), ...await paymentCoin(c.db, s, x.month, (await paid(c, s.id, x.month)).filter(p => p.id !== x.id))]);
  return OK;
});

/* ---------- Bosh sahifa va qoidalar ---------- */
on('GET', 'home', 'user', async c => {
  const d = today(), w = weekday(d);
  const G = await c.all(`SELECT g.*, count(s.id) n, count(a.status) marked, coalesce(sum(a.status<>'y'),0) came, coalesce(sum(a.status='y'),0) absent
    FROM groups g LEFT JOIN students s ON s.group_id=g.id AND s.archived=0 LEFT JOIN attendance a ON a.student_id=s.id AND a.day=? WHERE ${c.scope} GROUP BY g.id`, d);
  const money = await c.q(`SELECT coalesce(sum(fee),0) expected, coalesce(sum(min(fee,paid)),0) got, coalesce(sum(paid<fee),0) debtors FROM (
    SELECT s.fee, (SELECT coalesce(sum(amount),0) FROM payments WHERE student_id=s.id AND month=?) paid
    FROM students s JOIN groups g ON g.id=s.group_id WHERE s.archived=0 AND s.fee>0 AND ${c.scope})`, d.slice(0, 7)).first();
  return { money, groups: G.map(groupOut).filter(g => g.days.includes(w)).map(g => ({ ...g, time: g.day_times[w] || g.time })).sort((a, b) => (a.time || '99').localeCompare(b.time || '99')) };
});
on('GET', 'rules', 'user', async c => { const r = await rules(c.db); return RULES.map(([k, l, def]) => ({ key: k, label: l, def, value: r[k] })); });
on('PUT', 'rules', 'admin', async c => {
  const out = {};
  for (const [k] of RULES) { const v = Number(c.body[k]); if (!Number.isInteger(v) || Math.abs(v) > 1000) throw new Bad('Qiymat −1000 dan 1000 gacha butun son boʻlsin'); out[k] = v; }
  await c.q("INSERT INTO settings VALUES ('rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(out)).run();
  return OK;
});

async function handle(req, env) {
  const url = new URL(req.url);
  for (const [method, re, access, fn] of routes) {
    const m = method === req.method && url.pathname.match(re);
    if (!m) continue;
    const c = await context(req, env, url);
    if (access !== 'open' && !c.me) throw new Bad('Avval tizimga kiring', 401);
    if (access === 'admin' && !c.me.is_admin) throw new Bad('Bu amal faqat administrator uchun', 403);
    return fn(c, m[1] && Number(m[1]));
  }
  throw new Bad('Topilmadi', 404);
}

/* ---------- Telegram ---------- */
const setSetting = (c, k, v) => c.q('INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)', k, v).run();
on('GET', 'tg', 'user', async c => {
  const cfg = await tgConfig(c.db);
  return { bot: cfg?.bot || '', morning: await c.q("SELECT value FROM settings WHERE key='morning'").first('value') === '1', left: await c.q('SELECT count(*) n FROM outbox').first('n') };
});
on('PUT', 'tg', 'admin', async c => {
  const token = String(c.body.token ?? '').trim();
  if (!/^\d+:[\w-]{30,}$/.test(token)) throw new Bad('Bot tokeni notoʻgʻri koʻrinishda');
  const me = await tgApi(token, 'getMe').catch(() => null);
  if (!me?.ok) throw new Bad('Telegram bu tokenni qabul qilmadi');
  const secret = await sha('tg-hook:' + token);
  const hook = await tgApi(token, 'setWebhook', { url: c.origin + '/api/tg/hook', secret_token: secret, allowed_updates: ['message'] });
  if (!hook.ok) throw new Bad('Botni saytga ulab boʻlmadi. Birozdan keyin qayta urining');
  await setSetting(c, 'tg', JSON.stringify({ token, bot: me.result.username, secret }));
  return { bot: me.result.username };
});
on('DELETE', 'tg', 'admin', async c => {
  const cfg = await tgConfig(c.db);
  if (cfg) await tgApi(cfg.token, 'deleteWebhook').catch(() => null);
  await c.q("DELETE FROM settings WHERE key='tg'").run();
  return OK;
});
on('PUT', 'tg/morning', 'admin', async c => { await setSetting(c, 'morning', c.body.on ? '1' : '0'); return OK; });
on('POST', 'tg/hook', 'open', async c => {
  const cfg = await tgConfig(c.db);
  if (!cfg || !await same(c.req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', cfg.secret)) throw new Bad('Ruxsat yoʻq', 403);
  await incoming(c.db, cfg, c.body);
  return OK;
});
on('POST', 'tg/flush', 'user', c => flush(c.db));

on('GET', 'parents', 'user', async c => {
  const g = await c.group(c.query.group);
  const missing = await c.all('SELECT s.id FROM students s LEFT JOIN links l ON l.student_id=s.id WHERE s.group_id=? AND s.archived=0 AND l.code IS NULL', g.id);
  if (missing.length) await c.db.batch(missing.map(s => c.q('INSERT OR IGNORE INTO links (student_id,code) VALUES (?,?)', s.id, crypto.randomUUID().replaceAll('-', '').slice(0, 16))));
  return c.all(`SELECT s.id, ${NAME} name, l.code, (SELECT count(*) FROM parents p WHERE p.student_id=s.id) n
    FROM students s JOIN links l ON l.student_id=s.id WHERE s.group_id=? AND s.archived=0 ORDER BY name`, g.id);
});
on('DELETE', 'parents/:id', 'user', async (c, id) => { await c.student(id); await c.q('DELETE FROM parents WHERE student_id=?', id).run(); return OK; });

/** Oʻquvchilar ota-onalarining chatlari: {student_id: [chat]} */
async function chats(c) {
  const out = {};
  for (const p of await c.all(`SELECT p.student_id, p.chat FROM parents p JOIN students s ON s.id=p.student_id JOIN groups g ON g.id=s.group_id WHERE s.archived=0 AND ${c.scope}`)) (out[p.student_id] ??= []).push(p.chat);
  return out;
}
const connected = async c => { if (!await tgConfig(c.db)) throw new Bad('Avval Sozlamalarda Telegram botni ulang'); };
/** Navbatga qoʻyib, birinchi qismini darhol yuboradi */
async function deliver(c, list) {
  if (!list.length) throw new Bad('Ulangan ota-ona topilmadi');
  await queue(c.db, list);
  return { total: list.length, ...await flush(c.db) };
}

/* ---------- Yakun va xabarlar ---------- */
/* Ish reja: guruhning mavzulari roʻyxati, d — mavzu oʻtilgan sana */
const planOf = async (c, gid) => JSON.parse(await c.q('SELECT value FROM settings WHERE key=?', 'plan:' + gid).first('value') || '[]');
on('GET', 'plan', 'user', async c => planOf(c, (await c.group(c.query.group)).id));
on('PUT', 'plan', 'user', async c => {
  const g = await c.group(c.body.group_id), items = c.body.items;
  if (!Array.isArray(items) || items.length > 300) throw new Bad('Ish rejada 300 tagacha mavzu boʻlsin');
  await setSetting(c, 'plan:' + g.id, JSON.stringify(items.map(x => ({ t: str(x?.t, 200, 'Mavzu'), d: isDay(x?.d) ? x.d : '' }))));
  return OK;
});

async function summary(c, q) {
  const g = await c.group(q.group), to = pastDay(q.day), week = q.kind === 'week';
  const monday = new Date(Date.parse(to + 'T00:00:00Z') - ((weekday(to) + 6) % 7) * 864e5).toISOString().slice(0, 10);
  const from = week ? monday : to;
  const topics = (await planOf(c, g.id)).filter(x => x.d >= from && x.d <= to).map(x => x.t).join('; ');
  const paid = await c.all('SELECT p.student_id, sum(p.amount) sum FROM payments p JOIN students s ON s.id=p.student_id WHERE s.group_id=? AND p.month=? GROUP BY p.student_id', g.id, to.slice(0, 7));
  return (await stats(c, g.id, from, to)).map(s => {
    let text = week ? weekText(s, from, to) : dayText(s, to, g.name);
    const rest = s.fee - (paid.find(p => p.student_id === s.id)?.sum || 0);
    if (text && topics) text += `\n📖 Oʻtilgan mavzu: ${topics}`;
    if (text && s.fee > 0) text += `\n💰 Shu oy toʻlovi: ${rest > 0 ? 'qoldiq ' + rest.toLocaleString('ru-RU') + ' soʻm' : 'toʻliq toʻlangan'}`;
    return { id: s.id, name: s.name, text };
  });
}
on('GET', 'summary', 'user', async c => { const list = await summary(c, c.query), p = await chats(c); return list.map(s => ({ ...s, parents: p[s.id]?.length || 0 })); });
on('POST', 'summary', 'user', async c => {
  await connected(c);
  const p = await chats(c);
  return deliver(c, (await summary(c, c.body)).filter(s => s.text).flatMap(s => (p[s.id] || []).map(chat => ({ chat, text: s.text }))));
});

/** to: 'all' | 'debt' | 'g:<id>'. {ism} va {qarz} har bir oʻquvchiga moslanadi. */
async function targets(c, to) {
  const m = today().slice(0, 7);
  const g = String(to).startsWith('g:') ? await c.group(to.slice(2)) : null;
  if (!g && !['all', 'debt'].includes(to)) throw new Bad('Kimga yuborishni tanlang');
  const list = await c.all(`SELECT s.id, ${NAME} name, s.group_id, s.fee - (SELECT coalesce(sum(amount),0) FROM payments WHERE student_id=s.id AND month=?) debt
    FROM students s JOIN groups g ON g.id=s.group_id WHERE s.archived=0 AND ${c.scope} ORDER BY name`, m);
  return list.filter(s => g ? s.group_id === g.id : to === 'debt' ? s.debt > 0 : true);
}
on('POST', 'message', 'user', async c => {
  await connected(c);
  const text = str(c.body.text, 3000, 'Xabar matni'), p = await chats(c), seen = new Set(), out = [];
  for (const s of await targets(c, c.body.to)) for (const chat of p[s.id] || []) {
    const t = text.replaceAll('{ism}', s.name).replaceAll('{qarz}', Math.max(0, s.debt).toLocaleString('ru-RU') + ' soʻm');
    if (!seen.has(chat + '|' + t)) { seen.add(chat + '|' + t); out.push({ chat, text: t }); }
  }
  return deliver(c, out);
});

/* ---------- Uyga vazifa va materiallar ---------- */
on('GET', 'homework', 'user', async c => c.all('SELECT * FROM homework WHERE group_id=? ORDER BY id DESC LIMIT 30', (await c.group(c.query.group)).id));
on('DELETE', 'homework/:id', 'user', async (c, id) => {
  const h = await c.q('SELECT * FROM homework WHERE id=?', id).first();
  if (!h) throw new Bad('Vazifa topilmadi', 404);
  await c.group(h.group_id);
  await c.q('DELETE FROM homework WHERE id=?', id).run();
  return OK;
});
on('POST', 'homework', 'user', async c => {
  const g = await c.group(c.body.group_id), text = str(c.body.text, 900, 'Vazifa matni'), due = c.body.due ? String(c.body.due) : '';
  if (due && !isDay(due)) throw new Bad('Muddat notoʻgʻri');
  const file = c.body.file instanceof File && c.body.file.size ? c.body.file : null;
  if (file && file.size > 10e6) throw new Bad('Fayl 10 MB dan kichik boʻlsin', 413);
  const message = `📚 ${g.name}: uyga vazifa\n\n${text}${due ? `\n\nTopshirish muddati: ${due.slice(8)}.${due.slice(5, 7)}.${due.slice(0, 4)}` : ''}`;
  const p = await chats(c), list = [...new Set((await targets(c, 'g:' + g.id)).flatMap(s => p[s.id] || []))];
  const cfg = await tgConfig(c.db);
  let fileId = '', first = 0;
  if (file) {
    if (!cfg || !list.length) throw new Bad('Fayl yuborish uchun bot va kamida bitta ota-ona ulangan boʻlsin');
    // Fayl bir marta yuklanadi, qolganlarga Telegram bergan raqami boʻyicha ketadi
    for (; first < Math.min(list.length, 5) && !fileId; first++) {
      const f = new FormData();
      f.append('chat_id', list[first]); f.append('caption', message); f.append('document', file, file.name);
      const r = await tgApi(cfg.token, 'sendDocument', f);
      const d = r.result?.document || r.result?.video || r.result?.audio;
      fileId = r.ok && d ? d.file_id : '';
    }
    if (!fileId) throw new Bad('Telegram faylni qabul qilmadi');
  }
  await c.q('INSERT INTO homework (group_id,text,due,day) VALUES (?,?,?,?)', g.id, text + (file ? `\n📎 ${file.name}` : ''), due, today()).run();
  if (!cfg) return { total: 0, sent: 0, failed: 0, left: 0 };
  await queue(c.db, list.slice(first).map(chat => ({ chat, text: message, file: fileId })));
  const r = await flush(c.db);
  return { total: list.length, ...r, sent: r.sent + (file ? 1 : 0) };
});

/* ---------- Hisobot ---------- */
on('GET', 'report', 'user', async c => {
  const g = await c.group(c.query.group), m = month(c.query.month);
  const list = await stats(c, g.id, m + '-01', lastDay(m));
  const paid = await c.all('SELECT p.student_id, sum(p.amount) sum FROM payments p JOIN students s ON s.id=p.student_id WHERE s.group_id=? AND p.month=? GROUP BY p.student_id', g.id, m);
  return list.map(({ marks, grades, total, ...s }) => ({ ...s, paid: paid.find(p => p.student_id === s.id)?.sum || 0 }));
});

export default {
  async fetch(req, env) {
    const H = { 'Access-Control-Allow-Origin': env.SITE_ORIGIN, 'Vary': 'Origin', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...H, 'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE', 'Access-Control-Allow-Headers': 'Authorization,Content-Type', 'Access-Control-Max-Age': '86400' } });
    let status = 200, out;
    try { out = await handle(req, env); }
    catch (e) {
      if (e instanceof Bad) { status = e.code; out = { error: e.message }; }
      else if (/UNIQUE constraint/.test(e.message)) { status = 409; out = { error: 'Bunday nom yoki login allaqachon bor' }; }
      else { console.error(e); status = 500; out = { error: 'Serverda xatolik yuz berdi' }; }
    }
    return Response.json(out, { status, headers: H });
  },
  async scheduled(e, env) {
    if (e.cron === '10 19 * * *') return closePreviousMonth(env.DB);
    await morning(env.DB);
    await flush(env.DB);
  },
};
