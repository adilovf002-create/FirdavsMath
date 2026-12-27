// Barcha sanalar Toshkent vaqti bo'yicha, server qayerda turganidan qat'i nazar.
const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tashkent' });
export const today = () => fmt.format(new Date());
export const weekday = d => new Date(d + 'T00:00:00Z').getUTCDay();
export const lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
export const prevMonth = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 2, 1)).toISOString().slice(0, 7);
export const isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') &&
  !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
export const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
// Guruhning shu sanada amal qiladigan dars kunlari: jadval oʻzgarishlari sanasi boʻyicha
export const daysOn = (g, d) => JSON.parse(g.plan || '[]').reduce((now, p) => p.from <= d ? p.days : now, JSON.parse(g.days));
