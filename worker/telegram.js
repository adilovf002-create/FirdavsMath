// Telegram bot: ota-onalarni ulash va navbat orqali xabar yuborish
import { today, weekday, daysOn } from './dates.js';

export const tgConfig = async db => JSON.parse(await db.prepare("SELECT value FROM settings WHERE key='tg'").first('value') || 'null');

export async function api(token, method, body) {
  const form = body instanceof FormData;
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', ...(body && { body: form ? body : JSON.stringify(body), ...(!form && { headers: { 'Content-Type': 'application/json' } }) }) });
  return r.json();
}

export const queue = (db, list) => list.length ? db.batch(list.map(m => db.prepare('INSERT INTO outbox (chat,text,file,created_at) VALUES (?,?,?,?)').bind(m.chat, m.text, m.file || '', Date.now()))) : null;

/** Bitta chaqiruvda koʻpi bilan 40 ta xabar (Cloudflare cheklovi). Qolganini keyingi chaqiruv yuboradi. */
export async function flush(db) {
  const cfg = await tgConfig(db);
  const count = async () => await db.prepare('SELECT count(*) n FROM outbox').first('n');
  if (!cfg) return { sent: 0, failed: 0, left: await count() };
  const rows = (await db.prepare('SELECT * FROM outbox ORDER BY id LIMIT 40').all()).results;
  let sent = 0, failed = 0;
  for (const m of rows) {
    // Avval navbatdan olinadi: ikki chaqiruv bir xabarni ikki marta yubormasin
    if (!(await db.prepare('DELETE FROM outbox WHERE id=?').bind(m.id).run()).meta.changes) continue;
    let ok = false;
    try {
      const r = await api(cfg.token, m.file ? 'sendDocument' : 'sendMessage', m.file ? { chat_id: m.chat, document: m.file, caption: m.text } : { chat_id: m.chat, text: m.text });
      ok = r.ok;
    } catch { /* tarmoq xatosi: yuborilmagan deb hisoblanadi */ }
    ok ? sent++ : failed++;
  }
  return { sent, failed, left: await count() };
}

/** Ota-ona yoki oʻqituvchi botga yozganda */
export async function incoming(db, cfg, update) {
  const m = update.message;
  if (!m || m.chat?.type !== 'private') return;
  const chat = m.chat.id, text = String(m.text || '').trim(), who = [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ').slice(0, 80);
  const say = t => api(cfg.token, 'sendMessage', { chat_id: chat, text: t });
  const code = text.startsWith('/start p_') ? text.slice(9).trim() : '';
  if (!code) return say('Assalomu alaykum! Farzandingizga ulanish uchun oʻqituvchi bergan havolani bosing.');
  const s = await db.prepare("SELECT s.id, trim(s.last_name || ' ' || s.first_name) name FROM links l JOIN students s ON s.id=l.student_id WHERE l.code=?").bind(code).first();
  if (!s) return say('Havola notoʻgʻri. Oʻqituvchidan yangisini soʻrang.');
  await db.prepare('INSERT OR REPLACE INTO parents (student_id,chat,name) VALUES (?,?,?)').bind(s.id, chat, who).run();
  return say(`✅ Siz ${s.name} ga ulandingiz. Darsdagi natijalar va eʼlonlar shu yerga keladi.`);
}

export const DAY_NAMES = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];

/** Ertalabki eslatma: bugun darsi bor guruhlarning ota-onalariga, kuniga bir marta */
export async function morning(db) {
  const on = await db.prepare("SELECT value FROM settings WHERE key='morning'").first('value'), d = today();
  if (on !== '1') return;
  if (await db.prepare("SELECT value FROM settings WHERE key='morningSent'").first('value') === d) return;
  await db.prepare("INSERT OR REPLACE INTO settings (key,value) VALUES ('morningSent',?)").bind(d).run();
  const rows = (await db.prepare(`SELECT p.chat, trim(s.last_name || ' ' || s.first_name) name, g.name group_name, g.days, g.plan, g.time, g.day_times
    FROM parents p JOIN students s ON s.id=p.student_id JOIN groups g ON g.id=s.group_id WHERE s.archived=0`).all()).results;
  const w = weekday(d);
  await queue(db, rows.filter(r => daysOn(r, d).includes(w)).map(r => {
    const t = JSON.parse(r.day_times)[w] || r.time;
    return { chat: r.chat, text: `☀️ Assalomu alaykum, xayrli tong!\n\nBugun (${DAY_NAMES[w]}) ${t ? 'soat ' + t + ' da ' : ''}${r.group_name} darsi boʻladi.\nFarzandingiz ${r.name} darsga oʻz vaqtida yetib kelishini soʻraymiz. ⏰\n\nAl-Xorazmiy oʻquv markazi` };
  }));
}
