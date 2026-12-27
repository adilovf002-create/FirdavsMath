import { today, lastDay, prevMonth } from './dates.js';

export const RULES = [
  ['k', 'Darsga oʻz vaqtida keldi', 5], ['l', 'Darsga kechikib keldi', 3],
  ['v', 'Darsga juda kechikib keldi', 1], ['y', 'Darsga kelmadi', -5],
  ['actha', 'Darsda faol qatnashdi', 3], ['actyoq', 'Darsda yetarlicha faol boʻlmadi', 1],
  ['payok', 'Oylik toʻlov oʻsha oy ichida', 40], ['paylate', 'Oylik toʻlov keyingi oyga qoldi', -40],
];
export const label = k => RULES.find(r => r[0] === k)[1];

export async function rules(db) {
  const v = await db.prepare("SELECT value FROM settings WHERE key='rules'").first('value'), own = v ? JSON.parse(v) : {};
  return Object.fromEntries(RULES.map(([k, , def]) => [k, own[k] ?? def]));
}

/** Avtomatik tanga: bitta kalitga bitta yozuv. n = 0 boʻlsa yozuv oʻchadi. Soʻrovlar roʻyxatini qaytaradi (batch uchun). */
export function setAuto(db, key, sid, n, day, reason) {
  const q = [db.prepare('DELETE FROM coins WHERE auto_key = ?').bind(key)];
  if (n) q.push(db.prepare('INSERT INTO coins (student_id,n,day,auto_key,reason,created_at) VALUES (?,?,?,?,?,?)').bind(sid, n, day, key, reason, Date.now()));
  return q;
}
export const markCoin = (db, r, kind, sid, day, rule) => setAuto(db, `${kind}|${day}|${sid}`, sid, rule ? r[rule] : 0, day, rule ? label(rule) : '');

/** Toʻlov tangasi toʻlovlar roʻyxatidan hisoblanadi. payments — oʻzgarishdan keyingi holat. */
export async function paymentCoin(db, s, month, payments) {
  let sum = 0, done = '';
  for (const p of [...payments].sort((a, b) => a.day.localeCompare(b.day))) { sum += p.amount; if (!done && s.fee > 0 && sum >= s.fee) done = p.day; }
  const r = await rules(db), key = `p|${month}|${s.id}`;
  if (done && done.slice(0, 7) <= month) return setAuto(db, key, s.id, r.payok, done, label('payok'));
  let late = !!done;
  if (!late && s.fee > 0 && month < today().slice(0, 7) && !(s.joined.slice(0, 7) === month && +s.joined.slice(8) >= 20))
    late = sum > 0 || !!await db.prepare('SELECT 1 x FROM attendance WHERE student_id=? AND day LIKE ? LIMIT 1').bind(s.id, month + '%').first();
  return setAuto(db, key, s.id, late ? r.paylate : 0, lastDay(month), label('paylate'));
}

/** Har kuni: oʻtgan oyda qatnashib, toʻlovini yopmaganlarga. Takror ishlasa ham bitta yozuv boʻladi. */
export async function closePreviousMonth(db) {
  const m = prevMonth(today().slice(0, 7)), n = (await rules(db)).paylate;
  if (!n) return;
  await db.prepare(`INSERT OR IGNORE INTO coins (student_id,n,day,auto_key,reason,created_at)
    SELECT s.id, ?1, ?2, 'p|' || ?3 || '|' || s.id, ?4, ?5 FROM students s
    WHERE s.archived=0 AND s.fee>0 AND NOT (substr(s.joined,1,7)=?3 AND substr(s.joined,9)>='20')
    AND (SELECT coalesce(sum(amount),0) FROM payments WHERE student_id=s.id AND month=?3) < s.fee
    AND (EXISTS (SELECT 1 FROM attendance WHERE student_id=s.id AND substr(day,1,7)=?3) OR EXISTS (SELECT 1 FROM payments WHERE student_id=s.id AND month=?3))`)
    .bind(n, lastDay(m), m, label('paylate'), Date.now()).run();
}
