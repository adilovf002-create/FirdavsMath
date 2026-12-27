// Hisobotlar va ota-onalarga yuboriladigan matnlar
import { DAY_NAMES } from './telegram.js';
import { weekday } from './dates.js';

const NAME = "trim(s.last_name || ' ' || s.first_name)";
const dm = d => `${d.slice(8)}.${d.slice(5, 7)}`;
const MARK = { k: '✅ oʻz vaqtida keldi', l: '⏰ kechikib keldi', v: '🕒 juda kech keldi', y: '❌ kelmadi' };

/** Guruhdagi har bir oʻquvchining from..to oraligʻidagi koʻrsatkichlari */
export async function stats(c, group, from, to) {
  const q = sql => c.all(sql, group, from, to);
  const [students, att, grades, coins] = await Promise.all([
    c.all(`SELECT s.id, ${NAME} name, s.fee, (SELECT coalesce(sum(n),0) FROM coins WHERE student_id=s.id AND substr(day,1,7)=?2 AND day<=?3) total
      FROM students s WHERE s.group_id=?1 AND s.archived=0 ORDER BY name`, group, to.slice(0, 7), to),
    q('SELECT a.* FROM attendance a JOIN students s ON s.id=a.student_id WHERE s.group_id=? AND a.day BETWEEN ? AND ? ORDER BY a.day'),
    q(`SELECT x.*, CASE x.kind WHEN 'cw' THEN l.cw_max ELSE l.hw_max END max FROM grades x JOIN students s ON s.id=x.student_id
      LEFT JOIN lessons l ON l.group_id=s.group_id AND l.day=x.day WHERE s.group_id=? AND x.day BETWEEN ? AND ? ORDER BY x.day`),
    q('SELECT c.student_id, sum(c.n) n FROM coins c JOIN students s ON s.id=c.student_id WHERE s.group_id=? AND c.day BETWEEN ? AND ? GROUP BY c.student_id'),
  ]);
  return students.map(s => {
    const marks = att.filter(a => a.student_id === s.id), own = grades.filter(g => g.student_id === s.id);
    const pct = kind => {
      const l = own.filter(g => g.kind === kind && g.max > 0), max = l.reduce((n, g) => n + g.max, 0);
      return max ? Math.round(100 * l.reduce((n, g) => n + g.score, 0) / max) : null;
    };
    return { ...s, marks, grades: own, k: 0, l: 0, v: 0, y: 0, ...marks.reduce((n, a) => ({ ...n, [a.status]: (n[a.status] || 0) + 1 }), {}),
      cw: pct('cw'), hw: pct('hw'), coins: coins.find(x => x.student_id === s.id)?.n || 0 };
  });
}

const gradeText = g => `${g.kind === 'cw' ? 'Sinf ishi (CW)' : 'Uy vazifasi (HW)'}: ${g.score}${g.max ? ' / ' + g.max : ''}`;
const sign = n => n > 0 ? '+' + n : n;

/** Kunlik yakun. Shu kuni hech narsa belgilanmagan boʻlsa null. */
export function dayText(s, day, group) {
  if (!s.marks.length && !s.grades.length && !s.coins) return null;
  const lines = [...s.marks.map(a => 'Davomat: ' + MARK[a.status]), ...s.grades.map(gradeText)];
  return `🏁 ${s.name}: ${dm(day)}, ${DAY_NAMES[weekday(day)]} kungi dars yakuni (${group}).\n\n${lines.join('\n')}${lines.length ? '\n\n' : ''}🪙 Shu kungi tangalar: ${sign(s.coins)}\nBu oydagi jami tangalari: ${s.total} ta`;
}

export function weekText(s, from, to) {
  if (!s.marks.length && !s.grades.length && !s.coins) return null;
  const n = s.k + s.l + s.v;
  return `📊 ${s.name}: haftalik natija (${dm(from)} – ${dm(to)}).\n\nDarsga keldi: ${n} marta${s.l + s.v ? ` (shundan kechikib: ${s.l + s.v})` : ''}\nKelmadi: ${s.y} marta`
    + (s.cw === null ? '' : `\nSinf ishi (CW): ${s.cw}%`) + (s.hw === null ? '' : `\nUy vazifasi (HW): ${s.hw}%`)
    + `\n\n🪙 Bu hafta: ${sign(s.coins)} tanga\nBu oydagi jami tangalari: ${s.total} ta`;
}
