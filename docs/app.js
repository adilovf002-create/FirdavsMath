import { API } from './config.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MON = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const WD = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'], WS = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];
const wd = d => new Date(d + 'T00:00:00Z').getUTCDay();
const dayName = d => `${+d.slice(8)}-${MON[+d.slice(5, 7) - 1]}`;
const cap = s => s[0].toUpperCase() + s.slice(1);
const monName = m => `${cap(MON[+m.slice(5) - 1])} ${m.slice(0, 4)}`;
const digits = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const money = n => digits(n) + ' soʻm';
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
const shiftDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const shiftMon = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)).toISOString().slice(0, 7);
/* Davomat pogʻonalari: bazadagi belgi -> [maʼnosi, ustundagi raqam, katakdagi belgi] */
const STATUS = { y: ['Kelmadi', 0, '✕'], k: ['Oʻz vaqtida keldi', 1, '✓'], l: ['Kechikib keldi', 2, 'K'], v: ['Juda kech keldi', 3, 'J'] };
/* Katakni ketma-ket bosganda: boʻsh → ✓ → ✕ → K → J → boʻsh */
const CYCLE = [null, 'k', 'y', 'l', 'v'];
const legend = () => `<div class="legend sm">${CYCLE.slice(1).map(k => `<span><i class="mk ${k}">${STATUS[k][2]}</i>${STATUS[k][0]} (${STATUS[k][1]})</span>`).join('')}</div>`;
const mkHtml = k => k ? `<span class="mk ${k}">${STATUS[k][2]}</span>` : '<span class="mute">·</span>';

/* Guruhning shu sanada amal qiladigan dars kunlari (server bilan bir xil qoida) */
const daysOn = (g, d) => g.plan.reduce((now, p) => p.from <= d ? p.days : now, g.base);
const WEEK = [1, 2, 3, 4, 5, 6];
const dmy = d => `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const st = { me: null, today: '', group: null, month: '', archived: false, tab: 'yakun', kind: 'day', day: '' };
/* Hisobot ustunlari: [nomi, qiymati] */
const REP = [['Keldi', s => s.k + s.l + s.v], ['Kechikdi', s => s.l], ['Juda kech', s => s.v], ['Kelmadi', s => s.y], ['CW', s => s.cw], ['HW', s => s.hw], ['Tanga', s => s.coins], ['Toʻladi', s => s.paid], ['Qarzi', s => Math.max(0, s.fee - s.paid)]];
/* Tayyor xabar shablonlari */
const TPL = [['Dars vaqti', 'Hurmatli ota-onalar! Bugun dars soat 15:00 da boʻladi. Farzandingiz oʻz vaqtida kelishini soʻraymiz.'], ['Dars boʻlmaydi', 'Hurmatli ota-onalar! Bugun dars boʻlmaydi. Keyingi dars vaqtida koʻrishamiz.'],
  ['Toʻlov eslatmasi', 'Hurmatli ota-ona! {ism} uchun shu oylik toʻlovni oy oxirigacha amalga oshirishingizni soʻraymiz.'], ['Qarz eslatmasi', '🔔 Eslatma: {ism} uchun shu oylik toʻlovdan {qarz} qoldi.']];

/* Kirish belgisi shu brauzerda saqlanadi */
const token = { get: () => localStorage.getItem('fm-token') || '', set: t => t ? localStorage.setItem('fm-token', t) : localStorage.removeItem('fm-token') };
/* Parol serverga hech qachon oʻz holicha ketmaydi: brauzerda 600 000 marta xeshlanadi */
async function passKey(login, pw) {
  if (pw.length < 8) throw new Error('Parol kamida 8 belgidan iborat');
  const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: e.encode('firdavsmath:' + login.trim().toLowerCase()) }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function api(method, url, body) {
  let r;
  const file = body instanceof FormData;
  try { r = await fetch(API + '/api/' + url, { method, headers: { ...(token.get() && { Authorization: 'Bearer ' + token.get() }), ...(body && !file && { 'Content-Type': 'application/json' }) }, body: body && (file ? body : JSON.stringify(body)) }); }
  catch { throw new Error('Server bilan aloqa yoʻq. Internetni tekshiring'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && st.me) { st.me = null; token.set(''); dlg.close(); boot(); }
  if (!r.ok) throw new Error(j.error || 'Xatolik yuz berdi');
  return j;
}
const get = u => api('GET', u);
let tt;
function toast(t) { $('#toast').textContent = t; clearTimeout(tt); tt = setTimeout(() => { $('#toast').textContent = ''; }, 3000); }

/* ---------- Oyna ---------- */
const dlg = $('#dlg');
function form(title, body, onSave, save = 'Saqlash') {
  dlg.innerHTML = `<form><h2>${esc(title)}</h2>${body}<p class="err" role="alert"></p><div class="acts"><button type="button" data-close>Bekor qilish</button><button class="pri">${save}</button></div></form>`;
  $('form', dlg).onsubmit = async e => {
    e.preventDefault(); const b = $('.pri', dlg); b.disabled = true;
    try { await onSave(new FormData(e.target), e.target); dlg.close(); await render(); } catch (x) { $('.err', dlg).textContent = x.message; } finally { b.disabled = false; }
  };
  dlg.showModal();
}
const confirmBox = (title, text, act, save) => form(title, `<p class="mute">${esc(text)}</p>`, act, save);
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });

/* ---------- Sahifalar ---------- */
const I = {
  reja: '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  jadval: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  bugun: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>', jurnal: '<path d="M9 11l3 3 8-8"/><path d="M20 12v8H4V4h10"/>',
  tangalar: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v8M9.5 10h5M9.5 14h5"/>', tolov: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10.5h18M7 15h3"/>',
  oquvchilar: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.6M18 15c2 .7 3.1 2.4 3.5 5"/>', xabarlar: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>', hisobot: '<path d="M4 20h16"/><path d="M7 20v-7M12 20V5M17 20v-10"/>', sozlamalar: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};
const PAGES = [['bugun', 'Bugun'], ['jurnal', 'Jurnal'], ['jadval', 'Dars jadvalim'], ['reja', 'Ish reja'], ['tangalar', 'Tangalar'], ['tolov', 'Toʻlov'], ['xabarlar', 'Xabarlar'], ['hisobot', 'Hisobot'], ['oquvchilar', 'Oʻquvchilar'], ['sozlamalar', 'Sozlamalar']];
const page = () => { const h = location.hash.slice(1).replace('davomat', 'jurnal'); return PAGES.some(p => p[0] === h) ? h : 'bugun'; };
const head = (t, sub, right = '') => `<div class="head"><div><h1>${t}</h1>${sub ? `<p class="mute">${sub}</p>` : ''}</div><div class="bar">${right}</div></div>`;
const monthNav = () => `<span class="nav"><button data-a="mon" data-v="-1" aria-label="Oldingi oy">‹</button><b>${monName(st.month)}</b><button data-a="mon" data-v="1" aria-label="Keyingi oy" ${st.month >= st.today.slice(0, 7) ? 'disabled' : ''}>›</button></span>`;
const groupSel = (G, all) => `<select data-c="group" aria-label="Guruh">${all ? '<option value="">Barcha guruhlar</option>' : ''}${G.map(g => `<option value="${g.id}" ${g.id === st.group ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`;
/* Oʻquv yili: sentyabrdan iyungacha */
function schoolMonths() {
  const y = +st.today.slice(0, 4), m = +st.today.slice(5, 7), y0 = m >= 9 ? y : y - 1;
  const L = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6].map(n => `${n >= 9 ? y0 : y0 + 1}-${String(n).padStart(2, '0')}`);
  if (m === 7 || m === 8) L.push(st.today.slice(0, 7));
  return L;
}
const chip = (act, attr, on, text) => `<button class="chip" data-a="${act}" ${attr} aria-pressed="${on}">${text}</button>`;
/* Oʻrtacha foiz: qoʻyilgan baholar yigʻindisi / ularning maksimal yigʻindisi */
function percent(students, k, day) {
  let got = 0, max = 0;
  for (const s of students) for (const [d, x] of Object.entries(s[k])) { if (day && d !== day) continue; const m = cache.j.lessons[d]?.[k + '_max']; if (m) { got += x; max += m; } }
  return max ? Math.round(got / max * 100) + '%' : '—';
}
function updateStats() {
  if (!$('main [data-stat]')) return;
  for (const e of document.querySelectorAll('main [data-stat]')) {
    const id = +e.dataset.id;
    e.textContent = percent(id ? cache.j.students.filter(s => s.id === id) : cache.j.students, e.dataset.stat, e.dataset.day);
  }
}
const inGroup = L => st.group ? L.filter(x => x.group_id === st.group) : L;
const noGroups = () => `<div class="card empty">${st.me.is_admin ? 'Hali guruh yoʻq.<br><button class="pri" data-a="groupNew">Birinchi guruhni qoʻshish</button>' : 'Sizga hali guruh biriktirilmagan. Administratorga ayting.'}</div>`;
let cache = {};

const VIEW = {
  async bugun() {
    const h = await get('home'), pct = h.money.expected ? Math.round(h.money.got / h.money.expected * 100) : 0;
    return head(`${WD[wd(st.today)]}, ${dayName(st.today)}`, 'Bugungi darslar') + `<div class="stack"><div class="card">${h.groups.map(g => `<div class="lesson"><span class="t num">${esc(g.time) || '—'}</span><div><b>${esc(g.name)}</b><div class="mute sm">${!g.n ? 'Oʻquvchi yoʻq' : g.marked ? `Keldi ${g.came}, kelmadi ${g.absent}${g.marked < g.n ? `, belgilanmagan ${g.n - g.marked}` : ''}` : `${g.n} oʻquvchi, davomat belgilanmagan`}</div></div>
      <button class="${g.n && g.marked < g.n ? 'pri' : ''}" data-a="openDay" data-id="${g.id}">${g.n && g.marked >= g.n ? 'Davomatni koʻrish' : 'Davomat qilish'}</button></div>`).join('') || '<div class="empty">Bugun jadvalda dars yoʻq.</div>'}</div>
      <div class="card pad stack"><div class="head" style="margin:0"><h2>${cap(MON[+st.today.slice(5, 7) - 1])} toʻlovi</h2><a href="#tolov" class="sm" style="color:var(--blue)">Toʻlovlarni ochish</a></div>
      <div class="meter"><i style="width:${pct}%"></i></div><p class="num">${money(h.money.got)} yigʻildi <span class="mute">/ ${money(h.money.expected)} (${pct}%), ${h.money.debtors} oʻquvchi toʻliq toʻlamagan</span></p></div></div>`;
  },
  async jurnal() {
    const G = await get('groups'); if (!G.length) return head('Jurnal') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    const g = G.find(x => x.id === st.group), m = st.month, r = await get(`register?group=${g.id}&month=${m}`);
    /* Ustunlar: jadvaldagi dars kunlari va belgi qoʻyilgan kunlar */
    const set = new Set(r.days);
    for (let d = m + '-01'; d.startsWith(m); d = shiftDay(d, 1)) if (daysOn(g, d).includes(wd(d))) set.add(d);
    const days = [...set].sort();
    /* Nechanchi dars: qoʻlda kiritilgani ustun, qolgani ketma-ket sanaladi */
    let n = r.base; const num = {};
    for (const d of days) {
      const held = r.students.some(s => d in s.marks || d in s.cw || d in s.hw) || (d >= st.today && daysOn(g, d).includes(wd(d)));
      if (r.lessons[d]?.num) n = num[d] = r.lessons[d].num; else if (held) num[d] = ++n;
    }
    cache.j = { lessons: r.lessons, students: r.students, num };
    const now = d => d === st.today ? 'now' : '', last = days.filter(d => d <= st.today).pop();
    const dm = d => `${d.slice(8)}.${d.slice(5, 7)}`;
    const top = d => `<th colspan="3" class="day ${now(d)} ${d === last ? 'last' : ''}"><button class="hd" data-a="lesson" data-v="${d}"><b>${dm(d)}</b><span>${WS[wd(d)]}${num[d] ? ` · ${num[d]}-dars` : ''}</span></button></th>`;
    const sub = d => { const l = r.lessons[d] || {}; const none = d > st.today || !r.students.some(s => !s.archived && !s.marks[d]); return `<th class="day ${now(d)}">Davomat<button class="all" data-a="allK" data-v="${d}" title="Belgilanmaganlarning hammasiga 1 qoʻyish" ${none ? 'disabled' : ''}>Hammaga 1</button></th>` + ['cw', 'hw'].map(k => `<th class="gc ${now(d)}"><label class="hf"><b>${k.toUpperCase()}:</b><input class="hi" data-c="lesson" data-f="${k}" data-day="${d}" value="${esc(l[k])}" maxlength="30" placeholder="kod" autocomplete="off" enterkeyhint="next" aria-label="${k.toUpperCase()} mavzu kodi, ${dayName(d)}"></label><label class="hf"><span>max</span><input class="hi" type="number" inputmode="numeric" min="1" max="1000" step="1" data-c="lesson" data-f="${k}_max" data-day="${d}" value="${l[k + '_max'] ?? ''}" placeholder="—" enterkeyhint="next" aria-label="${k.toUpperCase()} maksimal baho, ${dayName(d)}"></label></th>`).join(''); };
    const cells = (s, d) => {
      const x = s.marks[d], l = r.lessons[d] || {}, off = d > st.today ? 'disabled' : '', who = `${esc(s.name)}, ${dayName(d)}`;
      return `<td class="day ${now(d)}"><button class="cell" data-a="cell" data-id="${s.id}" data-v="${d}" aria-label="${who}: ${x ? STATUS[x][0] : 'belgilanmagan'}" ${off}>${mkHtml(x)}</button></td>` +
        ['cw', 'hw'].map(k => `<td class="gc ${now(d)}"><input class="gr" type="number" inputmode="numeric" min="0" max="${l[k + '_max'] ?? ''}" step="1" value="${s[k][d] ?? ''}" data-c="grade" data-id="${s.id}" data-day="${d}" data-k="${k}" enterkeyhint="next" aria-label="${who}, ${k.toUpperCase()}" ${off}></td>`).join('');
    };
    return head('Jurnal') +
      `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === g.id, esc(x.name))).join('')}</div>` +
      `<div class="chips" role="group" aria-label="Oy">${schoolMonths().map(x => chip('setmon', `data-v="${x}"`, x === m, cap(MON[+x.slice(5) - 1]))).join('')}</div>` + (days.length && r.students.length ?
      legend() +
      `<div class="card scroll" data-key="${g.id}-${m}"><table class="reg num"><thead><tr><th class="nm" rowspan="2">Oʻquvchi</th>${days.map(top).join('')}<th rowspan="2" class="day">Keldi</th><th rowspan="2">Kelmadi</th><th rowspan="2" class="day">CW<br>oʻrtacha</th><th rowspan="2">HW<br>oʻrtacha</th></tr><tr>${days.map(sub).join('')}</tr></thead><tbody>${r.students.map(s => { const v = Object.values(s.marks), no = v.filter(x => x === 'y').length;
        return `<tr><td class="nm">${esc(s.name)}</td>${days.map(d => cells(s, d)).join('')}<td class="day came"><b>${v.length - no}</b></td><td class="miss ${no ? 'red' : ''}"><b>${no}</b></td><td class="day"><b data-stat="cw" data-id="${s.id}"></b></td><td><b data-stat="hw" data-id="${s.id}"></b></td></tr>`; }).join('')}</tbody><tfoot><tr><td class="nm">Guruh oʻrtachasi</td>${days.map(d => `<td class="day"></td><td><b data-stat="cw" data-day="${d}"></b></td><td><b data-stat="hw" data-day="${d}"></b></td>`).join('')}<td class="day"></td><td></td><td class="day"><b data-stat="cw"></b></td><td><b data-stat="hw"></b></td></tr></tfoot></table></div>`
      : `<div class="card empty">${r.students.length ? 'Bu oyda dars yoʻq.<br><a href="#jadval">Dars jadvalim boʻlimida kunlarni belgilang</a>' : 'Bu guruhda oʻquvchi yoʻq.<br><button class="pri" data-a="studentNew">Oʻquvchi qoʻshish</button>'}</div>`);
  },
  async jadval() {
    const G = await get('groups'); if (!G.length) return head('Dars jadvalim') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    const g = G.find(x => x.id === st.group); cache.plan = g;
    const names = L => L.length ? L.slice().sort((a, b) => (a || 7) - (b || 7)).map(d => WD[d]).join(', ') : 'kun belgilanmagan';
    const history = [{ from: '', days: g.base }, ...g.plan];
    const current = history.reduce((n, p, i) => p.from <= st.today ? i : n, 0);
    return head('Dars jadvalim') + `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === g.id, esc(x.name))).join('')}</div>
      <div class="stack" style="max-width:640px"><form id="plan" class="card pad"><h2>Hafta kunlari</h2>
      <div class="week">${WEEK.map(d => `<label><input type="checkbox" name="days" value="${d}" ${g.days.includes(d) ? 'checked' : ''}><span>${WD[d]}</span></label>`).join('')}</div>
      <label>Qaysi sanadan boshlab amal qiladi<input name="from" type="date" required value="${st.today}"></label>
      <p class="err" role="alert"></p><button class="pri">Jadvalni saqlash</button></form>
      <div class="card">${history.map((p, i) => `<div class="row"><div class="grow"><b>${p.from ? dmy(p.from) + ' dan' : 'Boshlangʻich jadval'}</b><div class="mute sm">${names(p.days)}</div></div>${i === current ? '<span class="tag">Hozir amalda</span>' : ''}</div>`).reverse().join('')}</div></div>`;
  },
  async reja() {
    const G = await get('groups'); if (!G.length) return head('Ish reja') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    const g = G.find(x => x.id === st.group), L = await get('plan?group=' + g.id); cache.reja = L;
    /* Oʻtilmagan mavzularga dars jadvali boʻyicha keyingi sanalar beriladi */
    const taken = new Set(L.map(x => x.d)), next = [];
    for (let d = st.today, i = 0; i < 900 && next.length < L.length; i++, d = shiftDay(d, 1)) if (!taken.has(d) && daysOn(g, d).includes(wd(d))) next.push(d);
    let k = 0; const done = L.filter(x => x.d).length;
    return head('Ish reja', L.length ? `${done} / ${L.length} mavzu oʻtildi` : '') + `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === g.id, esc(x.name))).join('')}</div>
      <div class="stack narrow"><div class="card">${L.map((x, i) => { const d = x.d || next[k++]; return `<div class="row top ${x.d ? 'done' : ''}"><b class="num mute no">${i + 1}</b><div class="grow"><div class="pre">${esc(x.t)}</div><div class="mute sm">${x.d ? 'Oʻtildi: ' + dmy(x.d) : d ? `Rejada: ${dmy(d)}, ${WD[wd(d)]}` : 'Dars kunlari belgilanmagan'}</div></div>
        <div class="aside"><button class="${x.d ? '' : 'pri'}" data-a="rejaDone" data-id="${i}">${x.d ? 'Bekor qilish' : 'Oʻtildi'}</button><button data-a="rejaEdit" data-id="${i}">Tahrirlash</button></div></div>`; }).join('') || '<div class="empty">Ish reja hali boʻsh. Pastga mavzularni yozing.</div>'}</div>
      <form id="reja" class="card pad"><label>Yangi mavzular, har biri alohida qatorda<textarea name="topics" rows="5" required placeholder="Natural sonlar&#10;Kasrlarni qoʻshish&#10;1-nazorat ishi"></textarea></label><p class="err" role="alert"></p><button class="pri">Rejaga qoʻshish</button></form></div>`;
  },
  async tangalar() {
    const [G, all] = await Promise.all([get('groups'), get('ranking?month=' + st.month)]); if (!G.length) return head('Tangalar') + noGroups();
    const L = inGroup(all); let p = 0;
    return head('Tangalar', 'Har oy boshida hisob noldan boshlanadi', groupSel(G, true) + monthNav()) + `<div class="card">${L.map((s, i) => { if (!i || L[i - 1].coins !== s.coins) p = i + 1;
      return `<div class="row"><b class="num mute" style="width:30px">${p}</b><div class="grow"><b>${esc(s.name)}</b><div class="mute sm">${esc(s.group_name)}</div></div><span class="coin num">${s.coins}</span><button data-a="history" data-id="${s.id}" data-n="${esc(s.name)}">Tarixi</button>${st.month === st.today.slice(0, 7) ? `<button data-a="bonus" data-id="${s.id}" data-n="${esc(s.name)}">Bonus, jarima</button>` : ''}</div>`; }).join('') || '<div class="empty">Oʻquvchi yoʻq.</div>'}</div>`;
  },
  async tolov() {
    const G = await get('groups'); if (!G.length) return head('Toʻlov') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    const months = schoolMonths(), R = await Promise.all(months.map(m => get('payments?month=' + m))), by = new Map();
    R.forEach((L, i) => { for (const s of L) { if (s.group_id !== st.group) continue; if (!by.has(s.id)) by.set(s.id, { ...s, m: {} }); by.get(s.id).m[months[i]] = { paid: s.paid, payments: s.payments }; } });
    const L = [...by.values()].sort((a, b) => a.name.localeCompare(b.name)); cache.pay = L;
    const now = m => m === st.today.slice(0, 7) ? 'now' : '';
    const sum = (list, m) => list.reduce((a, s) => a + (s.m[m]?.paid || 0), 0);
    const cell = (s, m) => {
      const paid = s.m[m]?.paid || 0, rest = Math.max(0, s.fee - paid), cls = !paid ? '' : rest ? 'part' : 'full';
      return `<td class="${now(m)}"><button class="pc ${cls}" data-a="payCell" data-id="${s.id}" data-v="${m}" aria-label="${esc(s.name)}, ${monName(m)}: ${paid ? money(paid) : 'toʻlov yoʻq'}">${paid ? `<b>${digits(paid)}</b>${rest ? `<span>qoldi ${digits(rest)}</span>` : ''}` : '<span class="mute">·</span>'}</button></td>`;
    };
    return head('Toʻlov') + `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === st.group, esc(x.name))).join('')}</div>` + (L.length ?
      `<div class="card scroll" data-key="pay-${st.group}"><table class="reg num"><thead><tr><th class="nm">Oʻquvchi</th>${months.map(m => `<th class="${now(m)}">${cap(MON[+m.slice(5) - 1])}<br><span class="sm">${m.slice(0, 4)}</span></th>`).join('')}<th class="day">Jami</th></tr></thead><tbody>${L.map(s => `<tr><td class="nm">${esc(s.name)}${s.archived ? ' <span class="tag">arxiv</span>' : ''}<div class="mute sm">${s.fee ? digits(s.fee) : 'oylik yozilmagan'}</div></td>${months.map(m => cell(s, m)).join('')}<td class="day"><b>${digits(months.reduce((a, m) => a + (s.m[m]?.paid || 0), 0))}</b></td></tr>`).join('')}</tbody><tfoot><tr><td class="nm">Yigʻildi</td>${months.map(m => `<td class="${now(m)}">${digits(sum(L, m))}</td>`).join('')}<td class="day">${digits(months.reduce((a, m) => a + sum(L, m), 0))}</td></tr></tfoot></table></div>`
      : '<div class="card empty">Bu guruhda oʻquvchi yoʻq.</div>');
  },
  async xabarlar() {
    const [G, tg] = await Promise.all([get('groups'), get('tg')]); if (!G.length) return head('Xabarlar') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    cache.G = G;
    const tab = st.tab, tabs = [['yakun', 'Yakun'], ['vazifa', 'Vazifa'], ['xabar', 'Xabar'], ['ulash', 'Ota-onalar']];
    const groups = `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === st.group, esc(x.name))).join('')}</div>`;
    let html = head('Xabarlar') + `<div class="chips tabs" role="group" aria-label="Turi">${tabs.map(([k, t]) => chip('tab', `data-v="${k}"`, k === tab, t)).join('')}</div>`;
    if (!tg.bot) html += `<div class="card pad note">Telegram bot hali ulanmagan. Matnlarni nusxalab yuborishingiz mumkin. ${st.me.is_admin ? '<a href="#sozlamalar">Sozlamalarda botni ulang</a>' : 'Administrator botni Sozlamalarda ulaydi.'}</div>`;
    if (tg.left) html += `<div class="card row"><span class="grow">Navbatda ${tg.left} ta xabar qoldi</span><button class="pri" data-a="flush">Yuborishni davom ettirish</button></div>`;
    if (tab === 'yakun') {
      st.day ||= st.today;
      const L = await get(`summary?group=${st.group}&day=${st.day}&kind=${st.kind}`), ready = L.filter(s => s.text), n = ready.reduce((a, s) => a + s.parents, 0); cache.sum = L;
      return html + groups + `<div class="stack narrow"><div class="card pad"><div class="chips" role="group" aria-label="Davr">${chip('kind', 'data-v="day"', st.kind === 'day', 'Kunlik')}${chip('kind', 'data-v="week"', st.kind === 'week', 'Haftalik')}</div>
        <label>${st.kind === 'week' ? 'Hafta (dushanbadan shu sanagacha)' : 'Sana'}<input type="date" data-c="day" value="${st.day}" max="${st.today}"></label>
        <button class="pri" data-a="sendSummary" ${tg.bot && n ? '' : 'disabled'}>Ota-onalarga yuborish (${n} ta)</button></div>
        <div class="card">${L.map(s => `<div class="row top"><div class="grow"><b>${esc(s.name)}</b><div class="pre sm">${s.text ? esc(s.text) : '<span class="mute">Belgi yoʻq</span>'}</div></div>${s.text ? `<div class="aside"><span class="tag">${s.parents ? s.parents + ' ta ota-ona' : 'ulanmagan'}</span><button data-a="copy" data-id="${s.id}">Nusxalash</button></div>` : ''}</div>`).join('') || '<div class="empty">Oʻquvchi yoʻq.</div>'}</div></div>`;
    }
    if (tab === 'vazifa') {
      const L = await get('homework?group=' + st.group);
      return html + groups + `<div class="stack narrow"><form id="hw" class="card pad"><h2>Yangi vazifa</h2><label>Vazifa matni<textarea name="text" rows="4" maxlength="900" required placeholder="125-bet, 1 – 10-misollar"></textarea></label>
        <label>Topshirish muddati<input type="date" name="due" min="${st.today}"></label><label>Fayl (video, PDF, rasm, Word), 10 MB gacha<input type="file" name="file"></label>
        <p class="err" role="alert"></p><button class="pri">${tg.bot ? 'Saqlash va yuborish' : 'Saqlash'}</button></form>
        <div class="card">${L.map(h => `<div class="row top"><div class="grow"><div class="pre">${esc(h.text)}</div><div class="mute sm">${dmy(h.day)}${h.due ? `, muddati ${dmy(h.due)}` : ''}</div></div><button class="link dan" data-a="hwDel" data-id="${h.id}">Oʻchirish</button></div>`).join('') || '<div class="empty">Hali vazifa yoʻq.</div>'}</div></div>`;
    }
    if (tab === 'xabar') return html + `<div class="stack narrow"><form id="msg" class="card pad"><label>Kimga<select name="to">${st.me.is_admin ? '<option value="all">Hamma ota-onalarga</option>' : '<option value="all">Guruhlarimning hammasiga</option>'}${G.map(g => `<option value="g:${g.id}">${esc(g.name)}</option>`).join('')}<option value="debt">Shu oy qarzi borlarga</option></select></label>
      <div class="chips">${TPL.map((t, i) => chip('tpl', `type="button" data-v="${i}"`, false, t[0])).join('')}</div>
      <label>Xabar matni<textarea name="text" rows="6" maxlength="3000" required></textarea></label><p class="sm mute">{ism} oʻrniga oʻquvchining ismi, {qarz} oʻrniga shu oygi qarzi yoziladi.</p>
      <p class="err" role="alert"></p><button class="pri" ${tg.bot ? '' : 'disabled'}>Yuborish</button></form></div>`;
    const P = await get('parents?group=' + st.group); cache.par = P; cache.bot = tg.bot;
    return html + groups + `<div class="stack narrow"><p class="mute sm">Ota-ona havolani bosib, Telegramda START tugmasini bosadi. Shundan keyin xabarlar unga keladi.</p><div class="card">${P.map(s => `<div class="row"><div class="grow"><b>${esc(s.name)}</b><div class="mute sm">${s.n ? s.n + ' ta Telegram ulangan' : 'ulanmagan'}</div></div>${s.n ? `<button class="link dan" data-a="unlink" data-id="${s.id}">Uzish</button>` : ''}<button data-a="link" data-id="${s.id}" ${tg.bot ? '' : 'disabled'}>Havolani nusxalash</button></div>`).join('') || '<div class="empty">Oʻquvchi yoʻq.</div>'}</div></div>`;
  },
  async hisobot() {
    const G = await get('groups'); if (!G.length) return head('Hisobot') + noGroups();
    if (!G.some(g => g.id === st.group)) st.group = G[0].id;
    const L = await get(`report?group=${st.group}&month=${st.month}`); cache.rep = L;
    const pc = v => v === null ? '—' : v + '%';
    return head('Hisobot', '', monthNav() + `<button data-a="csv" ${L.length ? '' : 'disabled'}>Excelga yuklab olish</button>`) + `<div class="chips" role="group" aria-label="Guruh">${G.map(x => chip('group', `data-id="${x.id}"`, x.id === st.group, esc(x.name))).join('')}</div>` + (L.length ?
      `<div class="card scroll" data-key="rep-${st.group}"><table class="reg num"><thead><tr><th class="nm">Oʻquvchi</th>${REP.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${L.map(s => `<tr><td class="nm">${esc(s.name)}</td>${REP.map((c, i) => `<td>${i === 4 || i === 5 ? pc(c[1](s)) : i === 7 || i === 8 ? digits(c[1](s)) : c[1](s)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="card empty">Bu guruhda oʻquvchi yoʻq.</div>');
  },
  async oquvchilar() {
    const [G, all] = await Promise.all([get('groups'), get('students' + (st.archived ? '?archived=1' : ''))]); cache = { G, S: all };
    if (!G.length) return head('Oʻquvchilar') + noGroups();
    return head(st.archived ? 'Arxiv' : 'Oʻquvchilar', `${inGroup(all).length} oʻquvchi`, groupSel(G, true) + `<button data-a="arch">${st.archived ? 'Faol oʻquvchilar' : 'Arxiv'}</button><button class="pri" data-a="studentNew">Oʻquvchi qoʻshish</button>`) + `<div class="stack"><div class="card">${inGroup(all).map(s => `<div class="row"><div class="grow"><b>${esc(s.name)}</b><div class="mute sm num">${esc(s.group_name)}${s.phone ? `, <a href="tel:${esc(s.phone.replace(/[^+\d]/g, ''))}" style="color:var(--blue)">${esc(s.phone)}</a>` : ''}${s.fee ? `, oyiga ${money(s.fee)}` : ''}</div></div>${st.archived ? `<button data-a="restore" data-id="${s.id}">Qaytarish</button>` : `<button data-a="studentEdit" data-id="${s.id}">Tahrirlash</button>`}</div>`).join('') || '<div class="empty">Oʻquvchi yoʻq.</div>'}</div>
      <div class="head" style="margin:14px 0 0"><h2>Guruhlar</h2>${st.me.is_admin ? '<button data-a="groupNew">Guruh qoʻshish</button>' : ''}</div><div class="card">${G.map(g => `<div class="row"><div class="grow"><b>${esc(g.name)}</b><div class="mute sm">${[`${g.n} oʻquvchi`, g.days.map(d => WS[d]).join(' / '), g.time, g.teacher || 'ustoz biriktirilmagan'].filter(Boolean).map(esc).join(', ')}</div></div>${st.me.is_admin ? `<button data-a="groupEdit" data-id="${g.id}">Tahrirlash</button>` : ''}</div>`).join('')}</div></div>`;
  },
  async sozlamalar() {
    const a = st.me.is_admin, [R, T, tg] = await Promise.all([get('rules'), a ? get('teachers') : [], get('tg')]); cache.T = T;
    const bot = a ? `<div class="head" style="margin:10px 0 0"><h2>Telegram bot</h2></div><div class="card">${tg.bot ? `<div class="row"><div class="grow"><b>@${esc(tg.bot)}</b><div class="mute sm">Saytga ulangan</div></div><button class="link dan" data-a="tgOff">Uzish</button></div>
      <div class="row"><div class="grow"><b>Ertalabki eslatma</b><div class="mute sm">Dars kuni soat 06:00 da ota-onalarga yuboriladi</div></div><button class="${tg.morning ? 'pri' : ''}" data-a="morning" data-v="${tg.morning ? '' : '1'}">${tg.morning ? 'Yoqilgan' : 'Oʻchirilgan'}</button></div>`
      : '<div class="row"><div class="grow"><b>Ulanmagan</b><div class="mute sm">@BotFather bergan tokenni kiritasiz</div></div><button class="pri" data-a="tgOn">Botni ulash</button></div>'}</div>` : '';
    return head('Sozlamalar', esc(st.me.name)) + `<div class="stack"><div class="card row"><div class="grow"><b>Parol</b><div class="mute sm">Almashtirilsa, boshqa qurilmalardan chiqariladi</div></div><button data-a="pass">Almashtirish</button><button data-a="logout">Chiqish</button></div>
      ${bot}
      ${a ? `<div class="head" style="margin:10px 0 0"><h2>Ustozlar</h2><button data-a="teacherNew">Ustoz qoʻshish</button></div><div class="card">${T.map(t => `<div class="row"><div class="grow"><b>${esc(t.name)}</b><div class="mute sm">${esc(t.login)}</div></div><span class="tag">${!t.active ? 'Oʻchirilgan' : t.is_admin ? 'Administrator' : 'Oʻz guruhlari'}</span>${t.id === st.me.id ? '' : `<button data-a="teacherEdit" data-id="${t.id}">Tahrirlash</button>`}</div>`).join('')}</div>` : ''}
      <div class="head" style="margin:10px 0 0"><h2>Avtomatik tangalar</h2>${a ? '<button data-a="rules">Oʻzgartirish</button>' : ''}</div><div class="card">${R.map(r => `<div class="row"><span class="grow">${esc(r.label)}</span><b class="num ${r.value < 0 ? 'red' : ''}">${signed(r.value)}</b></div>`).join('')}</div></div>`;
  },
};

/* ---------- Shakllar ---------- */
function studentForm(s) {
  const G = cache.G, cur = s?.group_id ?? st.group ?? G[0].id;
  form(s ? 'Oʻquvchini tahrirlash' : 'Yangi oʻquvchi', `<div class="two"><label>Familiya<input name="last_name" maxlength="40" value="${esc(s?.last_name)}"></label><label>Ism<input name="first_name" maxlength="40" required value="${esc(s?.first_name)}"></label></div>
    <label>Guruh<select name="group_id">${G.map(g => `<option value="${g.id}" ${g.id === cur ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
    <div class="two"><label>Telefon<input name="phone" type="tel" value="${esc(s?.phone)}" placeholder="+998 90 123 45 67"></label><label>Oylik toʻlov, soʻm<input name="fee" type="number" min="0" step="1" inputmode="numeric" value="${s?.fee || ''}"></label></div>
    <label>Qoʻshilgan sana<input name="joined" type="date" value="${esc(s ? s.joined : st.today)}"></label>${s ? `<button type="button" class="link dan" data-a="archive" data-id="${s.id}">Arxivga oʻtkazish</button>` : ''}`,
  async f => { const b = Object.fromEntries(f); b.group_id = +b.group_id; await api(s ? 'PUT' : 'POST', 'students' + (s ? '/' + s.id : ''), b); toast('Saqlandi'); });
}
async function groupForm(g) {
  const T = await get('teachers');
  form(g ? 'Guruhni tahrirlash' : 'Yangi guruh', `<label>Guruh nomi<input name="name" required maxlength="60" value="${esc(g?.name)}"></label>
    <label>Ustozi<select name="teacher_id"><option value="">Biriktirilmagan</option>${T.filter(t => t.active || t.id === g?.teacher_id).map(t => `<option value="${t.id}" ${t.id === g?.teacher_id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    ${g?.plan.length ? '<p class="sm mute">Dars kunlari «Dars jadvalim» boʻlimida oʻzgartiriladi.</p>' : ''}<div ${g?.plan.length ? 'hidden' : ''}><p class="sm mute" style="margin-bottom:6px">Dars kunlari</p><div class="days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label><input type="checkbox" name="days" value="${d}" aria-label="${WD[d]}" ${g?.days.includes(d) ? 'checked' : ''}><span>${WS[d]}</span></label>`).join('')}</div></div>
    <label>Dars vaqti<input name="time" type="time" value="${esc(g?.time)}"></label>
    <details><summary class="sm">Ayrim kunlarda boshqa vaqt</summary><div class="two" style="margin-top:10px">${[1, 2, 3, 4, 5, 6, 0].map(d => `<label>${WD[d]}<input type="time" name="t${d}" value="${esc(g?.day_times[d])}"></label>`).join('')}</div></details>
    ${g && !g.n ? `<button type="button" class="link dan" data-a="groupDel" data-id="${g.id}">Guruhni oʻchirish</button>` : ''}`,
  async f => { await api(g ? 'PUT' : 'POST', 'groups' + (g ? '/' + g.id : ''), { name: f.get('name'), teacher_id: +f.get('teacher_id') || null, days: f.getAll('days').map(Number), time: f.get('time'), day_times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, f.get('t' + d)])) }); toast('Saqlandi'); });
}
const pwd = (n, l, ac = 'new-password', req = 'required') => `<label>${l}<input name="${n}" type="password" autocomplete="${ac}" ${ac === 'new-password' ? 'minlength="8"' : ''} ${req}></label>`;
function teacherForm(t) {
  form(t ? t.name : 'Yangi ustoz', `<label>Ism-familiya<input name="name" required value="${esc(t?.name)}"></label>${t ? '' : '<label>Login<input name="login" required maxlength="40" autocapitalize="none" autocomplete="off"></label>'}
    ${t ? pwd('password', 'Yangi parol (oʻzgartirmasangiz, boʻsh qoldiring)', 'new-password', '') : pwd('password', 'Parol (kamida 8 belgi)')}
    <label class="check"><input type="checkbox" name="is_admin" ${t?.is_admin ? 'checked' : ''}>Administrator: hamma guruhlarni koʻradi</label>${t ? `<label class="check"><input type="checkbox" name="active" ${t.active ? 'checked' : ''}>Tizimga kira oladi</label>` : ''}`,
  async f => { const b = { name: f.get('name'), is_admin: f.has('is_admin') }; if (t) b.active = f.has('active'); else b.login = f.get('login'); if (f.get('password')) b.key = await passKey(t ? t.login : b.login, f.get('password')); await api(t ? 'PATCH' : 'POST', 'teachers' + (t ? '/' + t.id : ''), b); toast('Saqlandi'); });
}

/* Davomat belgisi darhol ekranda koʻrinadi, serverga navbat bilan yuboriladi */
let saving = Promise.resolve();
const latest = new Map();
const studentOf = id => cache.j.students.find(x => x.id === id);
function setMark(id, day, status) {
  const s = studentOf(id); if (!s) return;
  if (status) s.marks[day] = status; else delete s.marks[day];
  const cell = $(`main [data-a="cell"][data-id="${id}"][data-v="${day}"]`);
  if (cell) {
    cell.innerHTML = mkHtml(status);
    cell.setAttribute('aria-label', `${s.name}, ${dayName(day)}: ${status ? STATUS[status][0] : 'belgilanmagan'}`);
    const v = Object.values(s.marks), no = v.filter(x => x === 'y').length, row = cell.closest('tr');
    $('.came', row).innerHTML = `<b>${v.length - no}</b>`;
    $('.miss', row).innerHTML = `<b>${no}</b>`;
    $('.miss', row).classList.toggle('red', !!no);
    const all = $(`main [data-a="allK"][data-v="${day}"]`);
    if (all) all.disabled = !cache.j.students.some(x => !x.archived && !x.marks[day]);
  }
  const key = id + day, stamp = {};
  latest.set(key, stamp);
  saving = saving.then(async () => {
    if (latest.get(key) !== stamp) return; // shu katak yana bosilgan: faqat oxirgisi yuboriladi
    try { await api('PUT', 'attendance', { student_id: id, day, status }); }
    catch (e) { toast(e.message); await render(); }
  });
}
const nextMark = (id, day) => CYCLE[(CYCLE.indexOf(studentOf(id)?.marks[day] ?? null) + 1) % CYCLE.length];

/* Sichqonchaning oʻng tugmasi: katak ostida 0, 1, 2, 3 ustuni */
const pick = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'pick', popover: 'manual' }));
pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', 'Davomat');
let anchor = '', swallow = null;
const pickOpen = () => pick.matches(':popover-open');
const closePick = () => { if (pickOpen()) pick.hidePopover(); document.body.style.paddingBottom = ''; };
function placePick() {
  const cell = pickOpen() && $(anchor); if (!cell) return;
  const c = cell.getBoundingClientRect(), w = pick.offsetWidth;
  pick.style.top = c.bottom + 4 + 'px';
  pick.style.left = Math.min(document.documentElement.clientWidth - w - 4, Math.max(4, c.left + (c.width - w) / 2)) + 'px';
}
function pickBox(cell) {
  const id = +cell.dataset.id, day = cell.dataset.v, cur = studentOf(id)?.marks[day];
  anchor = `main [data-a="cell"][data-id="${id}"][data-v="${day}"]`;
  pick.innerHTML = ['y', 'k', 'l', 'v'].map(k => `<button class="mk ${k}" data-a="mark" data-id="${id}" data-day="${day}" data-v="${cur === k ? '' : k}" aria-pressed="${cur === k}" aria-label="${STATUS[k][1]}: ${STATUS[k][0]}" title="${STATUS[k][0]}">${STATUS[k][1]}</button>`).join('');
  document.body.style.paddingBottom = '';
  if (!pickOpen()) pick.showPopover();
  // Ustun doim pastdan chiqadi; joy yetmasa, avval jadval, keyin sahifa suriladi
  const need = () => cell.getBoundingClientRect().bottom + 8 + pick.offsetHeight - innerHeight;
  if (need() > 0) cell.closest('.scroll').scrollTop += need();
  if (need() > 0) { document.body.style.paddingBottom = need() + 'px'; scrollBy({ top: need(), behavior: 'instant' }); }
  placePick();
}
document.addEventListener('contextmenu', e => {
  const cell = e.target.closest('main [data-a="cell"]'); if (!cell || cell.disabled) return;
  e.preventDefault(); swallow = null; pickBox(cell);
});
// Ustun ochiq turganda boshqa joyga bosilsa, faqat yopiladi (belgi oʻzgarmaydi)
document.addEventListener('pointerdown', e => {
  swallow = null;
  if (!pickOpen() || pick.contains(e.target)) return;
  if (e.button === 0) swallow = e.target.closest('main [data-a="cell"]');
  closePick();
}, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') closePick(); });
addEventListener('scroll', placePick, true); addEventListener('resize', closePick); addEventListener('hashchange', closePick);

/* Darsning raqami, CW/HW mavzu kodi va maksimal bahosi */
function lessonForm(d) {
  const l = cache.j.lessons[d] || {}, group = st.group;
  const pair = (k, t) => `<div class="two"><label>${t} mavzu kodi<input name="${k}" maxlength="30" autocomplete="off" value="${esc(l[k])}"></label><label>${t} maksimal baho<input name="${k}_max" type="number" min="1" max="1000" step="1" inputmode="numeric" value="${l[k + '_max'] ?? ''}"></label></div>`;
  form(`${d.slice(8)}.${d.slice(5, 7)}, ${WD[wd(d)]}`, `<label>Dars raqami (boʻsh qolsa, oʻzi sanaladi)<input name="num" type="number" min="1" step="1" inputmode="numeric" placeholder="${cache.j.num[d] ?? ''}" value="${l.num ?? ''}"></label>${pair('cw', 'CW')}${pair('hw', 'HW')}`,
  async f => { await api('PUT', 'lesson', { ...Object.fromEntries(f), group_id: group, day: d }); toast('Saqlandi'); });
}
/* Baho, mavzu kodi va maksimal baho oynasiz, jadvalning oʻzida yoziladi. Serverga navbat bilan boradi */
function saveGrade(x) {
  if (x.validity.badInput) { x.value = x.defaultValue; return toast('Faqat son kiriting'); }
  const j = cache.j, id = +x.dataset.id, { day, k } = x.dataset, score = x.value === '' ? null : +x.value;
  saving = saving.then(async () => {
    try {
      await api('PUT', 'grade', { student_id: id, day, kind: k, score });
      x.defaultValue = x.value;
      const map = j.students.find(s => s.id === id)?.[k];
      if (map) { if (score === null) delete map[day]; else map[day] = score; updateStats(); }
    } catch (e) { x.value = x.defaultValue; toast(e.message); }
  });
}
function saveLesson(x) {
  if (x.validity.badInput) { x.value = x.defaultValue; return toast('Faqat son kiriting'); }
  const j = cache.j, group = st.group, { day, f } = x.dataset, isMax = f.endsWith('_max'), text = x.value.trim();
  const l = j.lessons[day] ||= { num: null, cw: '', hw: '', cw_max: null, hw_max: null };
  const before = l[f], value = isMax ? (text === '' ? null : +text) : text;
  const cells = v => { if (isMax) for (const g of document.querySelectorAll(`main .gr[data-day="${day}"][data-k="${f.slice(0, 2)}"]`)) g.max = v ?? ''; };
  l[f] = value; cells(value);
  saving = saving.then(async () => {
    try {
      await api('PUT', 'lesson', { group_id: group, day, num: l.num, cw: l.cw, hw: l.hw, cw_max: l.cw_max, hw_max: l.hw_max });
      x.defaultValue = x.value; updateStats();
    } catch (e) { l[f] = before; cells(before); x.value = x.defaultValue; toast(e.message); }
  });
}
document.addEventListener('focusin', e => {
  const x = e.target, c = x.dataset?.c; if (c !== 'grade' && c !== 'lesson') return;
  // Maksimal baho hali yoʻq boʻlsa, kursor oʻsha katakka oʻtadi
  if (c === 'grade' && !cache.j.lessons[x.dataset.day]?.[x.dataset.k + '_max']) {
    const top = $(`main .hi[data-day="${x.dataset.day}"][data-f="${x.dataset.k}_max"]`);
    if (top) { toast('Avval maksimal bahoni yozing'); top.focus(); return; }
  }
  x.select();
});

/* ---------- Amallar ---------- */
const find = (L, id) => L.find(x => x.id === +id);
/* Navbatda qolgan xabarlarni qism-qism yuboradi va natijani aytadi */
async function sendAll(r) {
  let { sent = 0, failed = 0, left = 0 } = r;
  while (left > 0) {
    toast(`Yuborilmoqda, ${left} ta qoldi`);
    const x = await api('POST', 'tg/flush', {});
    sent += x.sent; failed += x.failed;
    if (x.left >= left) break;
    left = x.left;
  }
  toast(`${sent} ta xabar yuborildi${failed ? `, ${failed} tasi yetib bormadi` : ''}`);
}
const savePlan = items => api('PUT', 'plan', { group_id: st.group, items });
async function copy(text) { await navigator.clipboard.writeText(text); toast('Nusxalandi'); }
function csv() {
  const q = v => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const rows = [['Oʻquvchi', ...REP.map(c => c[0])], ...cache.rep.map(s => [s.name, ...REP.map(c => c[1](s))])];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv' }));
  a.download = `hisobot-${st.month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const ACT = {
  tab: b => { st.tab = b.dataset.v; return render(); },
  kind: b => { st.kind = b.dataset.v; return render(); },
  flush: async () => { await sendAll({ left: (await get('tg')).left }); return render(); },
  sendSummary: b => confirmBox('Xabarlar yuborilsinmi?', `${b.textContent}. Yuborilgan xabarni qaytarib boʻlmaydi.`, async () => sendAll(await api('POST', 'summary', { group: st.group, day: st.day, kind: st.kind })), 'Yuborish'),
  copy: b => copy(find(cache.sum, b.dataset.id).text),
  tpl: b => { $('#msg textarea').value = TPL[+b.dataset.v][1]; },
  link: b => copy(`https://t.me/${cache.bot}?start=p_${find(cache.par, b.dataset.id).code}`),
  unlink: b => confirmBox('Ota-ona uzilsinmi?', 'Unga xabar bormaydi. Havola orqali qayta ulanishi mumkin.', () => api('DELETE', 'parents/' + b.dataset.id), 'Uzish'),
  hwDel: b => confirmBox('Vazifa oʻchirilsinmi?', 'Roʻyxatdan oʻchadi. Ota-onalarga yuborilgan xabar Telegramda qoladi.', () => api('DELETE', 'homework/' + b.dataset.id), 'Oʻchirish'),
  csv,
  rejaDone: async b => { const L = structuredClone(cache.reja), x = L[+b.dataset.id]; x.d = x.d ? '' : st.today; await savePlan(L); return render(); },
  rejaEdit: b => { const i = +b.dataset.id, x = cache.reja[i];
    form(`${i + 1}-mavzu`, `<label>Mavzu<input name="t" maxlength="200" required value="${esc(x.t)}"></label><label>Tartib raqami<input name="n" type="number" min="1" max="${cache.reja.length}" value="${i + 1}" required></label><label>Oʻtilgan sana (boʻsh boʻlsa, hali oʻtilmagan)<input name="d" type="date" value="${x.d}" max="${st.today}"></label><button type="button" class="link dan" data-a="rejaDel" data-id="${i}">Rejadan oʻchirish</button>`,
      async f => { const L = structuredClone(cache.reja); L.splice(i, 1); L.splice(+f.get('n') - 1, 0, { t: f.get('t'), d: f.get('d') }); await savePlan(L); }); },
  rejaDel: async b => { await savePlan(cache.reja.filter((_, i) => i !== +b.dataset.id)); dlg.close(); toast('Oʻchirildi'); return render(); },
  tgOn: () => form('Telegram botni ulash', '<p class="sm mute">Bot shu saytga ulangach, eski ilova undan ota-onalarning xabarini qabul qila olmay qoladi.</p><label>Bot tokeni<input name="token" type="password" required autocomplete="off"></label>', async f => { await api('PUT', 'tg', { token: f.get('token') }); toast('Bot ulandi'); }, 'Ulash'),
  tgOff: () => confirmBox('Bot uzilsinmi?', 'Sayt xabar yubormaydi va yangi ota-onalarni ulamaydi.', () => api('DELETE', 'tg'), 'Uzish'),
  morning: async b => { await api('PUT', 'tg/morning', { on: !!b.dataset.v }); return render(); },
  openDay: b => { st.group = +b.dataset.id; st.month = st.today.slice(0, 7); location.hash = 'jurnal'; },
  group: b => { st.group = +b.dataset.id; return render(); },
  setmon: b => { st.month = b.dataset.v; return render(); },
  cell: b => { if (swallow === b) { swallow = null; return; } closePick(); setMark(+b.dataset.id, b.dataset.v, nextMark(+b.dataset.id, b.dataset.v)); },
  lesson: b => lessonForm(b.dataset.v),
  mon: b => { st.month = shiftMon(st.month, +b.dataset.v); return render(); },
  mark: b => { closePick(); setMark(+b.dataset.id, b.dataset.day, b.dataset.v || null); },
  allK: async b => { await saving; await api('POST', 'attendance/rest', { group_id: st.group, day: b.dataset.v }); return render(); },
  bonus: b => form(b.dataset.n, `<label>Tanga soni (jarima uchun minus bilan)<input name="n" type="number" step="1" required placeholder="20 yoki -10"></label><label>Sababi<input name="reason" maxlength="120" placeholder="Olimpiadada 1-oʻrin"></label>`, async f => { await api('POST', 'coins', { student_id: +b.dataset.id, n: +f.get('n'), reason: f.get('reason') }); toast('Tanga yozildi'); }),
  history: async b => { const L = await get(`students/${b.dataset.id}/coins?month=${st.month}`); dlg.innerHTML = `<div class="stack"><h2>${esc(b.dataset.n)}, ${monName(st.month)}</h2><div>${L.map(c => `<div class="row" style="padding-inline:0"><div class="grow">${esc(c.reason)}<div class="mute sm">${dayName(c.day)}</div></div><b class="num ${c.n < 0 ? 'red' : ''}">${signed(c.n)}</b>${c.manual ? `<button class="link dan" data-a="coinDel" data-id="${c.id}">Oʻchirish</button>` : ''}</div>`).join('') || '<p class="mute">Bu oyda tanga yoʻq.</p>'}</div><div class="acts"><button data-close>Yopish</button></div></div>`; dlg.showModal(); },
  coinDel: async b => { await api('DELETE', 'coins/' + b.dataset.id); dlg.close(); toast('Oʻchirildi'); return render(); },
  payCell: b => { const s = find(cache.pay, b.dataset.id), m = b.dataset.v, c = s.m[m]; if (!c?.payments.length) return ACT.pay(b);
    const rest = Math.max(0, s.fee - c.paid);
    dlg.innerHTML = `<div class="stack"><h2>${esc(s.name)}, ${monName(m)}</h2><div>${c.payments.map(p => `<div class="row" style="padding-inline:0"><div class="grow num">${money(p.amount)}<div class="mute sm">${dayName(p.day)}</div></div><button class="link dan" data-a="payDel" data-id="${p.id}">Oʻchirish</button></div>`).join('')}</div><div class="acts"><button data-a="pay" data-id="${s.id}" data-v="${m}">${rest ? 'Qoldiqni toʻlash' : 'Yana toʻlov'}</button><button data-close>Yopish</button></div></div>`; dlg.showModal(); },
  pay: b => { const s = find(cache.pay, b.dataset.id), m = b.dataset.v, rest = Math.max(0, s.fee - (s.m[m]?.paid || 0)); if (dlg.open) dlg.close();
    form(`${s.name}, ${monName(m)}`, `<label>Summa, soʻm<input name="amount" type="number" min="1" step="1" inputmode="numeric" required value="${rest || ''}"></label>${rest ? `<p class="sm mute">Qoldiq: ${money(rest)}</p>` : ''}`, async f => { await api('POST', 'payments', { student_id: s.id, month: m, amount: +f.get('amount') }); toast('Toʻlov yozildi'); }, 'Toʻlovni yozish'); },
  payDel: b => { dlg.close(); confirmBox('Toʻlov oʻchirilsinmi?', 'Shu toʻlov uchun berilgan tanga ham qayta hisoblanadi.', async () => { await api('DELETE', 'payments/' + b.dataset.id); toast('Oʻchirildi'); }, 'Oʻchirish'); },
  arch: () => { st.archived = !st.archived; return render(); },
  studentNew: async () => { cache.G = await get('groups'); studentForm(); }, studentEdit: b => studentForm(find(cache.S, b.dataset.id)),
  archive: b => { dlg.close(); confirmBox('Arxivga oʻtkazilsinmi?', 'Oʻquvchi roʻyxatlarda koʻrinmaydi, lekin davomati va toʻlovlari saqlanadi. Keyin qaytarish mumkin.', () => api('POST', `students/${b.dataset.id}/archive`, { archived: true }), 'Arxivga oʻtkazish'); },
  restore: async b => { await api('POST', `students/${b.dataset.id}/archive`, { archived: false }); toast('Qaytarildi'); return render(); },
  groupNew: () => groupForm(), groupEdit: b => groupForm(find(cache.G, b.dataset.id)),
  groupDel: async b => { await api('DELETE', 'groups/' + b.dataset.id); dlg.close(); toast('Oʻchirildi'); return render(); },
  teacherNew: () => teacherForm(), teacherEdit: b => teacherForm(find(cache.T, b.dataset.id)),
  pass: () => form('Parolni almashtirish', pwd('old', 'Hozirgi parol', 'current-password') + pwd('password', 'Yangi parol (kamida 8 belgi)'), async f => { token.set((await api('POST', 'password', { old: await passKey(st.me.login, f.get('old')), key: await passKey(st.me.login, f.get('password')) })).token); toast('Parol almashtirildi'); }),
  rules: async () => { const R = await get('rules'); form('Avtomatik tangalar', `<p class="sm mute">Yangi qiymat keyingi belgilardan boshlab ishlaydi.</p>` + R.map(r => `<label>${esc(r.label)}<input type="number" step="1" required name="${r.key}" value="${r.value}"></label>`).join(''), async f => { await api('PUT', 'rules', Object.fromEntries([...f].map(([k, v]) => [k, +v]))); toast('Saqlandi'); }); },
  logout: async () => { await api('POST', 'logout', {}); st.me = null; token.set(''); return boot(); },
};
let busy = false;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b || busy) return;
  busy = true; try { await ACT[b.dataset.a](b); } catch (x) { toast(x.message); } finally { busy = false; }
});
document.addEventListener('change', e => {
  const c = e.target.dataset.c, v = e.target.value; if (!c) return;
  if (c === 'grade') return saveGrade(e.target);
  if (c === 'lesson') return saveLesson(e.target);
  if (c === 'group') st.group = +v || null;
  if (c === 'day') st.day = v;
  render();
});
document.addEventListener('submit', async e => {
  const f = e.target; if (f.id !== 'plan') return;
  e.preventDefault(); const b = $('.pri', f), d = new FormData(f); b.disabled = true;
  try { await api('PUT', 'schedule', { group_id: cache.plan.id, from: d.get('from'), days: d.getAll('days').map(Number) }); toast('Jadval saqlandi'); await render(); }
  catch (x) { $('.err', f).textContent = x.message; b.disabled = false; }
});

document.addEventListener('submit', async e => {
  const f = e.target; if (f.id !== 'reja') return;
  e.preventDefault(); const b = $('.pri', f); b.disabled = true;
  try { await savePlan([...cache.reja, ...new FormData(f).get('topics').split('\n').map(t => t.trim()).filter(Boolean).map(t => ({ t, d: '' }))]); toast('Qoʻshildi'); await render(); }
  catch (x) { $('.err', f).textContent = x.message; b.disabled = false; }
});
// Vazifa va xabar shakllari
document.addEventListener('submit', async e => {
  const f = e.target; if (f.id !== 'hw' && f.id !== 'msg') return;
  e.preventDefault(); const b = $('.pri', f), d = new FormData(f); b.disabled = true; $('.err', f).textContent = '';
  const fail = x => { $('.err', f).textContent = x.message; b.disabled = false; };
  try {
    if (f.id === 'hw') { d.set('group_id', st.group); const r = await api('POST', 'homework', d); await render(); if (r.total) await sendAll(r); else toast('Saqlandi'); return; }
    const to = f.elements.to.selectedOptions[0].textContent;
    confirmBox('Xabar yuborilsinmi?', `${to}. Yuborilgan xabarni qaytarib boʻlmaydi.`, async () => { await sendAll(await api('POST', 'message', Object.fromEntries(d))); f.reset(); }, 'Yuborish');
    b.disabled = false;
  } catch (x) { fail(x); }
});

// Enter bosilganda keyingi oʻquvchining shu katagiga oʻtadi
document.addEventListener('keydown', e => {
  const x = e.target, c = x.dataset?.c; if (e.key !== 'Enter' || (c !== 'grade' && c !== 'lesson')) return;
  e.preventDefault();
  if (c === 'lesson') { // kod → max → birinchi oʻquvchining bahosi
    const { day, f } = x.dataset, k = f.slice(0, 2);
    const to = f === k ? $(`main .hi[data-day="${day}"][data-f="${k}_max"]`) : $(`main .gr[data-day="${day}"][data-k="${k}"]:not([disabled])`);
    return to && x.value !== '' ? to.focus() : x.blur();
  }
  const next = x.closest('tr').nextElementSibling?.cells[x.closest('td').cellIndex]?.querySelector('input');
  next ? (next.focus(), next.select()) : x.blur();
});
addEventListener('hashchange', () => { if (st.me) { scrollTo(0, 0); render(); } });

/* ---------- Chizish ---------- */
let seq = 0;
async function render() {
  if (!st.me) return;
  const n = ++seq, p = page();
  if (!$('main')) $('#app').innerHTML = `<div class="shell"><nav class="side" aria-label="Boʻlimlar"><div class="brand">FirdavsMath</div>${PAGES.map(([k, t]) => `<a href="#${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>${t}</a>`).join('')}<div class="who">${esc(st.me.name)}<br><button data-a="logout">Chiqish</button></div></nav><main></main></div>`;
  for (const a of document.querySelectorAll('.side a')) { const on = a.hash === '#' + p; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
  document.title = PAGES.find(x => x[0] === p)[1] + ' · FirdavsMath';
  try {
    const h = await VIEW[p]();
    if (n !== seq) return;
    const old = $('main .scroll'), pos = old && [old.dataset.key, old.scrollLeft, old.scrollTop];
    const f = document.activeElement?.dataset, sel = f?.a && f.id ? `main [data-a="${f.a}"][data-id="${f.id}"]${f.v ? `[data-v="${f.v}"]` : ''}` : '';
    $('main').innerHTML = h; $('main').className = p; closePick(); updateStats();
    const box = $('main .scroll');
    if (box) { box.style.setProperty('--row1', $('thead tr', box).offsetHeight + 'px'); if (pos && pos[0] === box.dataset.key) { box.scrollLeft = pos[1]; box.scrollTop = pos[2]; } else { const t = $('th.now', box) || $('th.last', box); if (t) box.scrollLeft = Math.min(t.offsetLeft + t.offsetWidth - box.clientWidth + 8, t.offsetLeft - $('th.nm', box).offsetWidth); } }
    for (const c of document.querySelectorAll('main .chips [aria-pressed="true"]')) c.parentElement.scrollLeft = c.offsetLeft - c.parentElement.offsetLeft - 40;
    if (sel) $(sel)?.focus({ preventScroll: true });
  } catch (x) { if (n === seq && st.me) $('main').innerHTML = `<div class="card empty">${esc(x.message)}<br><button data-a="retry">Qayta urinish</button></div>`; }
}
ACT.retry = () => render();
async function boot() {
  let r; try { r = await get('me'); } catch (x) { $('#app').innerHTML = `<div class="login"><div class="card"><p>${esc(x.message)}</p></div></div>`; return; }
  st.me = r.me; st.today = r.today; st.month ||= r.today.slice(0, 7);
  if (st.me) { $('#app').innerHTML = ''; return render(); }
  $('#app').innerHTML = `<div class="login"><div class="card"><h1>FirdavsMath</h1><p class="mute">${r.setup ? 'Birinchi administratorni yarating' : 'Davom etish uchun tizimga kiring'}</p><form>${r.setup ? '<label>Oʻrnatish kodi (sizga alohida berilgan)<input name="code" required autocomplete="off"></label><label>Ism-familiya<input name="name" required></label>' : ''}<label>Login<input name="login" required autocapitalize="none" autocomplete="username"></label>${pwd('password', r.setup ? 'Parol (kamida 8 belgi)' : 'Parol', r.setup ? 'new-password' : 'current-password')}<p class="err" role="alert"></p><button class="pri">${r.setup ? 'Yaratish va kirish' : 'Kirish'}</button></form></div></div>`;
  $('form').onsubmit = async e => { e.preventDefault(); const b = $('form .pri'); b.disabled = true; try { const { password, ...x } = Object.fromEntries(new FormData(e.target)); x.key = await passKey(x.login, password); token.set((await api('POST', r.setup ? 'setup' : 'login', x)).token); await boot(); } catch (x) { $('.err').textContent = x.message; b.disabled = false; } };
}
// Kechasi ochiq qolgan sahifada sana yangilansin
document.addEventListener('visibilitychange', async () => { if (document.hidden || !st.me || dlg.open || document.activeElement?.matches('main input')) return; try { const r = await get('me'); if (r.today !== st.today) st.today = r.today; render(); } catch {} });
boot();
