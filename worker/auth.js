// Parol brauzerda PBKDF2 (600 000 marta) bilan kalitga aylantiriladi va serverga faqat shu kalit keladi.
// Server uni yana tuz bilan xeshlab saqlaydi: baza oʻgʻirlansa ham na parolni, na kalitni bevosita olib boʻlmaydi.
const enc = new TextEncoder();
export const SESSION_MS = 30 * 86400000, WINDOW = 15 * 60000;
export const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
export const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));

export async function hashKey(key) { const salt = random(16); return [salt, await sha(salt + ':' + key)]; }
/** Vaqt boʻyicha sizdirmaydigan solishtirish: ikkala tomon bir xil uzunlikdagi xesh. */
export async function same(a, b) {
  const [x, y] = await Promise.all([sha('=' + a), sha('=' + b)]);
  let d = 0; for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
export const checkKey = async (key, t) => same(await sha((t?.salt || 'x') + ':' + key), t?.pass || '');

export async function createSession(db, teacherId) {
  const token = random(32);
  await db.batch([db.prepare('DELETE FROM sessions WHERE expires < ?').bind(Date.now()),
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').bind(await sha(token), teacherId, Date.now() + SESSION_MS)]);
  return token;
}
export async function blocked(db, limits) {
  for (const [key, max] of limits) if (await db.prepare('SELECT count(*) n FROM attempts WHERE key=? AND at>?').bind(key, Date.now() - WINDOW).first('n') >= max) return true;
  return false;
}
export const failed = (db, keys) => db.batch([db.prepare('DELETE FROM attempts WHERE at<?').bind(Date.now() - WINDOW),
  ...keys.map(k => db.prepare('INSERT INTO attempts VALUES (?,?)').bind(k, Date.now()))]);
