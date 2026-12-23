const $ = (id) => document.getElementById(id);
const WK = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

let cfg = {}, events = [], tone = null, busy = false;
let sel = day0(new Date());
let cur = new Date(sel.getFullYear(), sel.getMonth(), 1);
let lastToday = key(new Date());

const DOW = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
function parseSpec(text, base) {
  let t = text.trim();
  let d = new Date(base);
  let time = null, m, hasDate = false;
  const now = day0(new Date());
  const mk = (y, mo, dd) => { const x = new Date(y, mo - 1, dd); return (mo >= 1 && mo <= 12 && dd >= 1 && x.getMonth() === mo - 1 && x.getDate() === dd) ? x : null; };
  if ((m = t.match(/^(오늘|내일|모레|글피)\s*/))) {
    d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 }[m[1]]);
    t = t.slice(m[0].length); hasDate = true;
  } else if ((m = t.match(/^(이번\s*주|다음\s*주|담주)?\s*([일월화수목금토])요일(?=\s|$)\s*/))) {
    const tgt = DOW[m[2]], wk = m[1] ? m[1].replace(/\s/g, '') : '';
    const sun = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    if (wk === '다음주' || wk === '담주') d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + 7 + tgt);
    else if (wk === '이번주') d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + tgt);
    else { let diff = (tgt - now.getDay() + 7) % 7; d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff); }
    t = t.slice(m[0].length); hasDate = true;
  } else if ((m = t.match(/^(\d{4})\s*(?:[\/.\-]|년)\s*(\d{1,2})\s*(?:[\/.\-]|월)\s*(\d{1,2})\s*일?(?=\s|$)\s*/))) {
    const x = mk(+m[1], +m[2], +m[3]); if (!x) return { error: '없는 날짜야' };
    d = x; t = t.slice(m[0].length); hasDate = true;
  } else if ((m = t.match(/^(\d{1,2})\s*(?:[\/.\-]|월)\s*(\d{1,2})\s*일?(?=\s|$)\s*/))) {
    const mo = +m[1], dd = +m[2];
    if (mo >= 1 && mo <= 12 && dd >= 1 && dd <= 31) {
      const y = base.getFullYear();
      let x = mk(y, mo, dd); if (!x) return { error: '없는 날짜야' };
      if (now - x > 60 * 86400000) x = mk(y + 1, mo, dd) || x;
      d = x; t = t.slice(m[0].length); hasDate = true;
    }
  } else if ((m = t.match(/^(\d{1,2})일(?=\s|$)\s*/))) {
    const x = mk(base.getFullYear(), base.getMonth() + 1, +m[1]); if (!x) return { error: '없는 날짜야' };
    d = x; t = t.slice(m[0].length); hasDate = true;
  }
  if ((m = t.match(/^(오전|오후|저녁|밤|아침|낮)?\s*(\d{1,2})(?::(\d{2})|시(?:\s*(\d{1,2})분|\s*(반))?)(?=\s|$)\s*/))) {
    let h = +m[2];
    const mi = m[3] ? +m[3] : m[4] ? +m[4] : m[5] ? 30 : 0;
    const ap = m[1];
    if (h <= 24 && mi < 60) {
      if (ap === '오후' || ap === '저녁' || ap === '밤' || ap === '낮') { if (h < 12) h += 12; }
      else if (ap === '오전' || ap === '아침') { if (h === 12) h = 0; }
      else if (h >= 1 && h <= 6 && !/^0/.test(m[2])) h += 12;
      if (h === 24) h = 0;
      time = `${pad(h)}:${pad(mi)}`;
      t = t.slice(m[0].length);
    }
  }
  return { d, time, rest: t.trim(), found: hasDate || !!time };
}
function parseQuick(text, base) {
  const t = text.trim().replace(/^\/\s*/, '');
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '/') continue;
    const sp = parseSpec(t.slice(0, i), base);
    if (sp.error || !sp.found || sp.rest !== '') continue;
    const title = t.slice(i + 1).trim();
    if (!title) return { error: '/ 뒤에 일정 내용을 적어줘' };
    if (/^\d{1,2}(\s|$)/.test(title) && !sp.time && /^\d{1,2}$/.test(t.slice(0, i).trim())) continue;
    return { date: key(sp.d), time: sp.time, title, d: sp.d };
  }
  const r = parseSpec(t, base);
  if (r.error) return r;
  if (!r.rest) return { error: '일정 내용을 적어줘' };
  return { date: key(r.d), time: r.time, title: r.rest, d: r.d };
}

function evOf(k) {
  return events.filter((e) => e.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

function drawGrid() {
  const g = $('grid'); g.textContent = '';
  const first = new Date(cur.getFullYear(), cur.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const tk = key(new Date()), sk = key(sel);
  const map = {};
  events.forEach((e) => { (map[e.date] = map[e.date] || []).push(e); });
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = key(d);
    const b = document.createElement('button');
    b.className = 'd';
    if (d.getMonth() !== cur.getMonth()) b.classList.add('o');
    if (d.getDay() === 0) b.classList.add('su');
    if (d.getDay() === 6) b.classList.add('sa');
    if (k === tk) b.classList.add('td');
    if (k === sk) b.classList.add('sel');
    const list = (map[k] || []).sort((a, c) => (a.time || '').localeCompare(c.time || ''));
    b.setAttribute('aria-label', `${d.getMonth() + 1}월 ${d.getDate()}일${list.length ? ' 일정 ' + list.length + '건' : ''}`);
    const n = document.createElement('span'); n.className = 'n'; n.textContent = d.getDate(); b.appendChild(n);
    if (list.length) {
      b.appendChild(document.createElement('i'));
      list.slice(0, 3).forEach((e) => {
        const s = document.createElement('span'); s.className = 'ev';
        s.textContent = (e.time ? e.time + ' ' : '') + e.title; b.appendChild(s);
      });
      if (list.length > 3) { const s = document.createElement('span'); s.className = 'ev more'; s.textContent = `+${list.length - 3}`; b.appendChild(s); }
    }
    b.onclick = () => { sel = d; if (d.getMonth() !== cur.getMonth()) cur = new Date(d.getFullYear(), d.getMonth(), 1); draw(); };
    b.dataset.k = k;
    g.appendChild(b);
  }
}

function drawSide() {
  $('selT').textContent = `${sel.getMonth() + 1}월 ${sel.getDate()}일 ${WK[sel.getDay()]}요일`;
  const l = $('list'); l.textContent = '';
  const list = evOf(key(sel));
  if (!list.length) { const p = document.createElement('div'); p.className = 'empty'; p.textContent = '일정 없음'; l.appendChild(p); return; }
  list.forEach((e) => {
    const r = document.createElement('div'); r.className = 'e';
    const t = document.createElement('span'); t.className = 't'; t.textContent = e.time || '종일';
    const ti = document.createElement('span'); ti.className = 'ti'; ti.textContent = e.title; ti.title = e.title;
    const x = document.createElement('button'); x.textContent = '✕'; x.setAttribute('aria-label', e.title + ' 삭제');
    x.onclick = () => { events = events.filter((o) => o.id !== e.id); persist(); draw(); };
    r.append(t, ti, x); l.appendChild(r);
  });
}

function draw() {
  const dayView = cfg.view === 'day';
  document.body.classList.toggle('day', dayView);
  drawTitle();
  $('bView').textContent = dayView ? '월' : '일';
  $('bView').title = dayView ? '월별 보기로' : '일별 보기로';
  drawGrid(); drawSide();
}

function drawTitle() {
  const n = new Date();
  $('tDate').textContent = `${sel.getFullYear()}년 ${sel.getMonth() + 1}월 ${sel.getDate()}일 (${WK[sel.getDay()]})`;
  $('tTime').textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}:${pad(n.getSeconds())}`;
}
let popDate = null;
function hidePop() { $('pop').classList.remove('on'); popDate = null; }
function showPop(cell, d) {
  popDate = d;
  const pop = $('pop'), card = $('card').getBoundingClientRect(), r = cell.getBoundingClientRect();
  $('pDate').textContent = `${d.getMonth() + 1}월 ${d.getDate()}일 ${WK[d.getDay()]}요일`;
  $('pq').value = ''; $('pHint').textContent = ''; $('pHint').className = '';
  pop.classList.add('on');
  const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let left = r.left - card.left + r.width / 2 - pw / 2;
  left = Math.max(8, Math.min(card.width - pw - 8, left));
  let top = r.bottom - card.top + 4;
  if (top + ph > card.height - 8) top = r.top - card.top - ph - 4;
  pop.style.left = left + 'px'; pop.style.top = Math.max(8, top) + 'px';
  $('pq').focus();
}
function addPop() {
  const h = $('pHint'), v = $('pq').value;
  if (!popDate) return;
  if (!v.trim()) { h.className = 'err'; h.textContent = '일정을 먼저 입력해줘'; return; }
  const r = parseQuick(v, popDate);
  if (r.error) { h.className = 'err'; h.textContent = r.error; return; }
  events.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: r.date, time: r.time, title: r.title, notified: false });
  persist();
  sel = day0(r.d); cur = new Date(sel.getFullYear(), sel.getMonth(), 1);
  hidePop(); draw();
}

function move(n) {
  hidePop();
  if (cfg.view === 'day') {
    sel = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + n);
    cur = new Date(sel.getFullYear(), sel.getMonth(), 1);
  } else {
    cur = new Date(cur.getFullYear(), cur.getMonth() + n, 1);
    const last = new Date(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
    sel = new Date(cur.getFullYear(), cur.getMonth(), Math.min(sel.getDate(), last));
  }
  draw();
}

function persist() { window.api.saveEvents(events); }

function addQuick() {
  const v = $('q').value;
  const h = $('hint');
  if (!v.trim()) { h.className = 'err'; h.textContent = '일정을 먼저 입력해줘'; return; }
  const r = parseQuick(v, sel);
  if (r.error) { h.className = 'err'; h.textContent = r.error; return; }
  events.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: r.date, time: r.time, title: r.title, notified: false });
  persist();
  sel = day0(r.d); cur = new Date(sel.getFullYear(), sel.getMonth(), 1);
  $('q').value = '';
  h.className = ''; h.textContent = `${r.d.getMonth() + 1}/${r.d.getDate()}(${WK[r.d.getDay()]})${r.time ? ' ' + r.time : ''} 추가됨`;
  draw();
}

function preview() {
  const v = $('q').value, h = $('hint');
  h.className = '';
  if (!v.trim()) { h.textContent = ''; return; }
  const r = parseQuick(v, sel);
  h.textContent = r.error ? '' : `→ ${r.d.getMonth() + 1}/${r.d.getDate()}(${WK[r.d.getDay()]}) ${r.time || '종일'} · ${r.title}`;
}

function applyLook(op) {
  const eff = busy ? Math.max(op, 62) : op;
  document.documentElement.style.setProperty('--bga', String(eff / 100));
  document.body.classList.toggle('halo', cfg.halo !== 'off' && eff < 55);
  document.body.classList.toggle('light', cfg.theme === 'light');
  document.body.classList.toggle('tw', cfg.textColor === 'white');
  document.body.classList.toggle('tb', cfg.textColor === 'black');
  $('sOpV').textContent = (100 - op) + '%';
}
function seg(id, val) { [...$(id).children].forEach((b) => b.classList.toggle('on', b.dataset.v === String(val))); }
function applyCfg(c) {
  cfg = c;
  document.body.classList.toggle('wall', cfg.mode === 'wall');
  applyLook(cfg.bgOpacity);
  document.body.classList.toggle('lock', !!cfg.lock);
  $('sOp').value = String(100 - cfg.bgOpacity);
  $('sWall').value = String(cfg.wallScale || 85); $('sWallV').textContent = (cfg.wallScale || 85) + '%';
  document.body.classList.toggle('full', (cfg.wallScale || 85) >= 100);
  seg('sHalo', cfg.halo === 'off' ? 'off' : 'auto'); seg('sTxt', cfg.textColor || 'theme'); seg('sTone', cfg.autoTone === false ? 0 : 1); seg('sLock', cfg.lock ? 1 : 0);
  $('sMode').value = cfg.mode; $('sDays').value = String(cfg.alarmDays); $('sTime').value = cfg.alarmTime;
  seg('sSize', cfg.w); seg('sTheme', cfg.theme); seg('sAuto', cfg.autostart ? 1 : 0);
  draw();
}

$('grid').addEventListener('dblclick', (e) => {
  const c = e.target.closest('.d'); if (!c || !c.dataset.k) return;
  const [y, m, d] = c.dataset.k.split('-').map(Number);
  showPop(c, new Date(y, m - 1, d));
});
$('pAdd').onclick = addPop;
$('pq').addEventListener('keydown', (e) => { if (e.key === 'Enter') addPop(); else if (e.key === 'Escape') hidePop(); e.stopPropagation(); });
$('pq').addEventListener('input', () => {
  const h = $('pHint'); h.className = '';
  const v = $('pq').value; if (!v.trim() || !popDate) { h.textContent = ''; return; }
  const r = parseQuick(v, popDate);
  h.textContent = r.error ? '' : `→ ${r.d.getMonth() + 1}/${r.d.getDate()}(${WK[r.d.getDay()]}) ${r.time || '종일'} · ${r.title}`;
});
document.addEventListener('pointerdown', (e) => { if (popDate && !e.target.closest('#pop')) hidePop(); });
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('bToday').onclick = () => { hidePop(); sel = day0(new Date()); cur = new Date(sel.getFullYear(), sel.getMonth(), 1); draw(); };
$('bView').onclick = () => window.api.setCfg({ view: cfg.view === 'day' ? 'month' : 'day' });
function tab(v) { seg('sTab', v); document.querySelectorAll('.pg').forEach((g) => g.classList.toggle('on', g.dataset.p === v)); }
$('sTab').onclick = (e) => { if (e.target.dataset.v) tab(e.target.dataset.v); };
$('bSet').onclick = () => { tab('view'); $('set').classList.add('on'); };
$('setX').onclick = () => $('set').classList.remove('on');
$('add').onclick = addQuick;
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') addQuick(); e.stopPropagation(); });
$('q').addEventListener('input', preview);
$('sMode').onchange = (e) => window.api.setCfg({ mode: e.target.value });
$('sDays').onchange = (e) => window.api.setCfg({ alarmDays: +e.target.value });
$('sTime').onchange = (e) => { if (/^\d{2}:\d{2}$/.test(e.target.value)) window.api.setCfg({ alarmTime: e.target.value }); };
$('sSize').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ w: +e.target.dataset.v }); };
$('sCenter').onclick = () => window.api.center();
(() => {
  const el = $('sWall'); let on = false, sx = 0, sv = 85, tw = 1, raf = 0, val = 85;
  const show = () => { el.value = String(val); $('sWallV').textContent = val + '%'; };
  const live = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; window.api.wallLive(val); }); };
  el.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect(), z = (window.outerWidth / window.innerWidth) || 1;
    tw = Math.max(40, (r.width - 18) * z);
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - 9) / Math.max(1, r.width - 18)));
    sv = val = Math.round(40 + f * 60); sx = e.screenX; on = true;
    el.setPointerCapture(e.pointerId); e.preventDefault(); show(); live();
  });
  el.addEventListener('pointermove', (e) => {
    if (!on) return;
    val = Math.max(40, Math.min(100, Math.round(sv + (e.screenX - sx) / tw * 60)));
    show(); live();
  });
  const end = (e) => { if (!on) return; on = false; try { el.releasePointerCapture(e.pointerId); } catch (_) {} window.api.setCfg({ wallScale: val }); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    val = Math.max(40, Math.min(100, (+el.value || 85) + d)); show(); window.api.setCfg({ wallScale: val });
  });
})();
$('sOp').oninput = (e) => applyLook(100 - +e.target.value);
$('sOp').onchange = (e) => window.api.setCfg({ bgOpacity: 100 - +e.target.value });
$('sHalo').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ halo: e.target.dataset.v }); };
$('sTxt').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ textColor: e.target.dataset.v }); };
document.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { $('cMsg').textContent = b.dataset.c + ': 다음 버전에서 열려'; }; });
$('sTone').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ autoTone: e.target.dataset.v === '1' }); };
$('sLock').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ lock: e.target.dataset.v === '1' }); };
(() => {
  const g = $('grip'); let sx = 0, sw = 0, nw = 0, on = false, raf = 0;
  g.addEventListener('pointerdown', (e) => { on = true; sx = e.screenX; sw = nw = cfg.w || 340; g.setPointerCapture(e.pointerId); e.preventDefault(); });
  g.addEventListener('pointermove', (e) => {
    if (!on) return;
    nw = sw + (e.screenX - sx);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; window.api.resizeTo(nw); });
  });
  const end = (e) => { if (!on) return; on = false; try { g.releasePointerCapture(e.pointerId); } catch (_) {} window.api.setCfg({ w: nw }); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
})();
$('sTheme').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ theme: e.target.dataset.v }); };
$('sAuto').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ autostart: e.target.dataset.v === '1' }); };
$('sUpd').onclick = async () => { $('sUpd').textContent = '확인 중…'; await window.api.checkUpdate(); $('sUpd').textContent = '최신 상태면 그대로, 새 버전이면 곧 재시작'; setTimeout(() => { $('sUpd').textContent = '지금 확인'; }, 4000); };
$('sTest').onclick = () => window.api.testAlarm();
$('sHide').onclick = () => { $('set').classList.remove('on'); window.api.hide(); };
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowLeft') move(-1);
  else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'Escape') $('set').classList.remove('on');
});
let wheelLock = 0;
$('calwrap').addEventListener('wheel', (e) => {
  const now = Date.now(); if (now - wheelLock < 250) return; wheelLock = now;
  move(e.deltaY > 0 ? 1 : -1);
}, { passive: true });
setInterval(() => {
  const k = key(new Date());
  if (k !== lastToday) { lastToday = k; draw(); } else drawTitle();
}, 1000);

window.api.onCfg(applyCfg);
window.api.onTone((t) => { tone = t ? t.tone : null; busy = !!(t && t.busy); applyLook(cfg.bgOpacity); });
window.api.init().then((r) => { events = r.events || []; applyCfg(r.cfg); $('ver').textContent = 'v' + r.ver; });
if (typeof module !== 'undefined') module.exports = { parseQuick };
