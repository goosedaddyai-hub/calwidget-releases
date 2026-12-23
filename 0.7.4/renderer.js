const $ = (id) => document.getElementById(id);
const WK = ['일', '월', '화', '수', '목', '금', '토'];
const pad = (n) => String(n).padStart(2, '0');
const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

let cfg = {}, events = [], tone = null, busy = false;
let wlS = { connected: false, me: null, events: [] }, tgt = 'local', pref = 'local', aud = 'me';
const AUD = { me: ['나만', '나만'], all: ['팀 전체', '우리 팀 전체(대표님·조장·직원)'], lead: ['조장만', '조장들'], ceo: ['대표님만', '대표님'], ceol: ['대표님+조장', '대표님과 조장들'], ldr: ['팀장에게', '팀장들'], grp: ['내 조원', '내 조원들'], grpl: ['조원+팀장', '내 조원들과 팀장'] };
function audOpts() {
  const m = wlS.me || {};
  if (m.role === '대표') return ['me', 'all', 'ldr'];
  if (m.role === '팀장') return (m.scope_all || m.team === 'tr') ? ['me', 'all', 'lead', 'ceo', 'ceol'] : ['me', 'all'];
  if (m.role === '조장') return m.grp ? ['me', 'grp', 'grpl'] : ['me'];
  return ['me'];
}
function wlEv() {
  return (wlS.connected ? wlS.events : []).filter((e) => !e.hidden)
    .map((e) => {
      const m = String(e.body || '').match(/^(\d{1,2}):(\d{2})\s+(.+)$/s);
      const ok = m && +m[1] < 24 && +m[2] < 60;
      return { id: 'wl:' + e.id, wid: e.id, date: e.day, time: ok ? pad(+m[1]) + ':' + m[2] : null, title: ok ? m[3] : e.body, src: 'wl', aud: e.aud, mine: e.mine, by: e.author_name };
    });
}
let nvS = { connected: false, events: [] };
let kkS = { connected: false, events: [] };
function kkEv() {
  return (kkS.connected ? kkS.events : []).map((e) => ({ id: e.id, kid: e.evId, date: e.date, time: e.time, title: e.title, src: 'kk', write: e.write, recurring: e.recurring, kind: e.kind }));
}
function nvEv() {
  return (nvS.connected ? nvS.events : []).map((e) => ({ id: 'nv:' + e.id, href: e.href, date: e.date, time: e.time, title: e.title, src: 'nv', cal: e.cal, recurring: e.recurring }));
}
let gS = { accts: [], events: [] };
const gShort = (em) => String(em || '').split('@')[0].slice(0, 10);
function gEv() {
  return (gS.events || []).map((e) => ({ id: 'g:' + e.id, gid: e.id, date: e.date, time: e.time, title: e.title, src: 'g', acct: e.acct, cal: e.cal, write: e.write, recurring: e.recurring }));
}
const gOk = () => (gS.accts || []).filter((a) => a.err !== 'AUTH');
let hol = {};
const holOf = (k) => hol[k] || '';
const allEv = () => events.concat(wlEv(), nvEv(), kkEv(), gEv().filter((e) => !(hol[e.date] && /holiday@group\.v\.calendar\.google\.com$/.test(e.calId || ''))));
function ask(parts, yes) {
  return new Promise((res) => {
    const t = $('dlgT'); t.textContent = '';
    parts.forEach((p) => { if (typeof p === 'string') t.appendChild(document.createTextNode(p)); else { const b = document.createElement('b'); b.textContent = p.b; t.appendChild(b); } });
    $('dlgYes').textContent = yes;
    const done = (v) => { $('dlg').classList.remove('on'); $('dlgYes').onclick = $('dlgNo').onclick = $('dlg').onkeydown = null; res(v); };
    $('dlgYes').onclick = () => done(true); $('dlgNo').onclick = () => done(false);
    $('dlg').onkeydown = (e) => { if (e.key === 'Escape') done(false); e.stopPropagation(); };
    $('dlg').classList.add('on'); $('dlgNo').focus();
  });
}
function drawTg() {
  const any = wlS.connected || nvS.connected || kkS.connected || gOk().length > 0;
  document.body.classList.toggle('wlon', !!any);
  tgt = pref;
  if ((tgt === 'wl' && !wlS.connected) || (tgt === 'nv' && !nvS.connected) || (tgt === 'kk' && !kkS.connected) || (tgt.startsWith('g:') && !gOk().some((a) => 'g:' + a.email === tgt))) tgt = 'local';
  if (tgt !== 'wl') aud = 'me';
  if (!audOpts().includes(aud)) aud = 'me';
  ['tg1', 'tg2'].forEach((id) => {
    const c = $(id); c.textContent = '';
    if (!any) return;
    const sg = document.createElement('div'); sg.className = 'seg';
    [['local', (gS.sync && gS.sync.on) ? '내 일정' : '이 PC']].concat(wlS.connected ? [['wl', '전산']] : [], nvS.connected ? [['nv', '네이버']] : [], kkS.connected ? [['kk', '카카오']] : [], gOk().map((a) => ['g:' + a.email, gOk().length > 1 ? 'G·' + gShort(a.email) : '구글'])).forEach(([v, l]) => {
      const b = document.createElement('button'); b.textContent = l; b.classList.toggle('on', tgt === v);
      b.setAttribute('aria-pressed', String(tgt === v));
      b.onclick = () => { tgt = pref = v; aud = 'me'; drawTg(); window.api.setCfg({ tgt: v }); };
      sg.appendChild(b);
    });
    c.appendChild(sg);
    if (tgt === 'wl') {
      const se = document.createElement('select'); se.setAttribute('aria-label', '전산 공개 범위');
      audOpts().forEach((a) => { const o = document.createElement('option'); o.value = a; o.textContent = '공개: ' + AUD[a][0]; se.appendChild(o); });
      se.value = aud; se.classList.toggle('sh', aud !== 'me');
      se.onchange = () => { aud = se.value; drawTg(); };
      c.appendChild(se);
    }
  });
}
async function submit(r, h) {
  if (tgt.startsWith('g:')) {
    h.className = ''; h.textContent = '구글에 등록 중…';
    const res = await window.api.gAddEvent({ acct: tgt.slice(2), date: r.date, time: r.time, title: r.title });
    if (res.error) { h.className = 'err'; h.textContent = res.error === 'AUTH' ? '구글 로그인이 풀렸어. 다시 연결해줘' : '구글 등록 실패. 인터넷을 확인해줘'; return false; }
    return true;
  }
  if (tgt === 'kk' && kkS.connected) {
    h.className = ''; h.textContent = '카카오에 등록 중…';
    const res = await window.api.kkAdd({ date: r.date, time: r.time, title: r.title });
    if (res.error) { h.className = 'err'; h.textContent = res.error === 'AUTH' ? '카카오 연결이 풀렸어. 다시 연결해줘' : res.error === 'PERM' ? '이 카카오 계정은 아직 허용되지 않았어' : '카카오 등록 실패. 인터넷을 확인해줘'; return false; }
    return true;
  }
  if (tgt === 'nv' && nvS.connected) {
    h.className = ''; h.textContent = '네이버에 등록 중…';
    const res = await window.api.nvAdd({ date: r.date, time: r.time, title: r.title });
    if (res.error) { h.className = 'err'; h.textContent = res.error === 'AUTH' ? '네이버 연결이 풀렸어. 다시 연결해줘' : '네이버 등록 실패. 인터넷을 확인해줘'; return false; }
    return true;
  }
  if (tgt === 'wl' && wlS.connected) {
    const a = aud;
    if (a !== 'me') {
      const ok = await ask(['이 일정은 ', { b: AUD[a][1] }, '에게 보여. 전산에 등록할까?'], '등록');
      if (!ok) { h.className = ''; h.textContent = '등록 취소됨'; return false; }
    }
    h.className = ''; h.textContent = '전산에 등록 중…';
    const res = await window.api.wlAdd({ day: r.date, body: (r.time ? r.time + ' ' : '') + r.title, aud: a });
    aud = 'me'; drawTg();
    if (res.error) {
      h.className = 'err';
      h.textContent = res.error === 'AUTH' ? '전산 로그인이 풀렸어. 다시 연결해줘' : res.error === 'FORBIDDEN' ? '그 공개 범위는 권한이 없어' : '전산 등록 실패. 인터넷을 확인해줘';
      return false;
    }
    return true;
  }
  events.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: r.date, time: r.time, title: r.title, notified: false });
  persist();
  return true;
}
function drawWl() {
  const b = $('wlBox'); b.textContent = '';
  if (wlS.connected) {
    const n = document.createElement('span'); n.textContent = wlS.me ? `${wlS.me.name} · ${wlS.me.role}` : '연결됨';
    const x = document.createElement('button'); x.className = 'txt'; x.textContent = '해제';
    x.onclick = async () => { await window.api.wlLogout(); $('cMsg').textContent = '전산 연결을 해제했어'; };
    b.append(n, x); $('wlPinRow').hidden = true;
  } else {
    const c = document.createElement('button'); c.className = 'txt'; c.textContent = '연결';
    c.onclick = () => { $('wlPinRow').hidden = false; $('wlPin').value = ''; $('wlPin').focus(); $('cMsg').textContent = wlS.err === 'AUTH' ? '로그인이 만료됐어. 다시 연결해줘' : ''; };
    b.appendChild(c);
  }
}
function drawBan() {
  const sc = gS.sync && gS.sync.why === 'SCOPE' ? { email: gS.sync.email, scope: true } : null;
  const a = (gS.accts || []).find((x) => x.err === 'AUTH') || sc;
  $('ban').hidden = !a;
  if (!a) return;
  $('banT').textContent = a.err === 'AUTH' ? `구글 ${gShort(a.email)} 로그인이 만료됐어` : 'PC 간 동기화를 켜려면 메인 구글을 한 번만 다시 연결해줘';
  $('banB').onclick = async () => {
    $('banT').textContent = '브라우저에서 "계속"만 눌러줘…';
    const r = await window.api.gAdd(a.email);
    if (r.error === 'RESTART') return;
    if (!r.ok) { $('banT').textContent = '다시 연결 실패. 한 번 더 눌러줘'; }
  };
}
function drawG() {
  drawBan();
  const b = $('gBox'); b.textContent = '';
  (gS.accts || []).forEach((a, i) => {
    const r = document.createElement('div'); r.className = 'gA';
    const n = document.createElement('span'); n.textContent = (a.main ? '메인 · ' : '추가 · ') + a.email + (a.err === 'AUTH' ? ' (다시 연결 필요)' : '');
    if (a.err === 'AUTH') n.style.color = 'var(--sun)';
    const x = document.createElement('button'); x.className = 'txt'; x.textContent = '해제';
    x.onclick = async () => { await window.api.gRemove(a.email); $('cMsg').textContent = a.email + ' 연결을 해제했어'; };
    const mb = document.createElement('button'); mb.className = 'txt'; mb.textContent = '메인으로'; mb.hidden = !!a.main || a.err === 'AUTH' || !window.api.gSetMain;
    mb.onclick = async () => { if (!(await ask(['메인을 ', { b: a.email }, ' 로 바꿀까? 내 일정이 이 계정 드라이브에 저장돼.'], '변경'))) return; await window.api.gSetMain(a.email); $('cMsg').textContent = '메인 계정을 바꿨어'; };
    const bx = document.createElement('span'); bx.style.cssText = 'display:flex;gap:6px;flex:none'; bx.append(mb, x);
    r.append(n, bx); b.appendChild(r);
  });
  const y = gS.sync || {};
  if ((gS.accts || []).length) { const d = document.createElement('div'); d.className = 'gA'; const t = document.createElement('span'); t.style.opacity = '.75';
    const hm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
    t.textContent = y.on ? '내 일정 동기화 켜짐 · ' + (y.at ? hm(y.at) + ' 확인' : '확인 중') : y.why === 'SCOPE' ? '내 일정 동기화 꺼짐 · 메인 계정 다시 연결 필요' : y.why === 'AUTH' ? '내 일정 동기화 멈춤 · 메인 계정 로그인 만료' : y.why === 'NET' ? '내 일정 동기화 대기 · 인터넷 확인' : y.why === 'DENIED' ? '내 일정 동기화 실패 · 드라이브 권한 없음(다시 연결)' : '내 일정 동기화 실패 · 잠시 뒤 재시도';
    d.appendChild(t); b.appendChild(d); }
}
async function gAddClick() {
  const m = $('cMsg');
  m.textContent = '브라우저에서 구글 로그인을 마쳐줘. 창을 닫았으면 버튼을 다시 눌러';
  const r = await window.api.gAdd(null);
  if (r.error === 'RESTART') return;
  if (r.ok) { m.textContent = r.email + ' 연결됐어' + (r.saved ? '' : ' (이 PC는 로그인 저장이 안 돼)') + (r.main && !r.drive ? ' · 드라이브 권한 체크가 빠져서 동기화는 꺼져 있어' : ''); return; }
  m.textContent = r.error === 'DENIED' ? '구글 연결을 취소했어' : r.error === 'SCOPE' ? '캘린더 권한 체크가 빠졌어. 다시 연결하면서 체크해줘' : r.error === 'TIMEOUT' ? '시간이 지나서 취소됐어. 다시 눌러줘' : r.error === 'AUTH' ? '구글이 로그인을 거부했어. 다시 눌러줘' : '구글 연결 실패 (' + r.error + ')';
}
function drawKk() {
  const b = $('kkBox'); if (!b) return; b.textContent = '';
  const c = document.createElement('button'); c.className = 'txt';
  if (kkS.connected) {
    const n = document.createElement('span'); n.textContent = kkS.err === 'PERM' ? '권한 없음' : '톡캘린더 연결됨';
    c.textContent = '해제'; c.onclick = async () => { await window.api.kkLogout(); $('cMsg').textContent = '카카오 연결을 해제했어'; };
    b.append(n, c); return;
  }
  c.textContent = '연결';
  c.onclick = async () => {
    const m = $('cMsg'); m.textContent = '브라우저에서 카카오 로그인·동의를 마쳐줘. 창을 닫았으면 버튼을 다시 눌러';
    const r = await window.api.kkLogin();
    if (r.error === 'RESTART') return;
    m.textContent = r.ok ? '카카오 연결됐어' + (r.saved ? '' : ' (이 PC는 로그인 저장이 안 돼)') : r.error === 'DENIED' ? '카카오 연결을 취소했어' : r.error === 'SCOPE' ? '톡캘린더 동의가 빠졌어. 다시 연결하면서 체크해줘' : r.error === 'PERM' ? '이 카카오 계정은 아직 허용되지 않았어 (앱 팀원만 가능)' : r.error === 'PORT' ? '다른 프로그램이 연결용 포트를 쓰고 있어. 잠시 뒤 다시 눌러줘' : r.error === 'TIMEOUT' ? '시간이 지나서 취소됐어. 다시 눌러줘' : '카카오 연결 실패 (' + r.error + ')';
  };
  b.appendChild(c);
}
function drawNv() {
  const b = $('nvBox'); b.textContent = '';
  if (nvS.connected) {
    const n = document.createElement('span'); n.textContent = `${nvS.user} · 캘린더 ${(nvS.cals || []).length}개`;
    const x = document.createElement('button'); x.className = 'txt'; x.textContent = '해제';
    x.onclick = async () => { await window.api.nvLogout(); $('cMsg').textContent = '네이버 연결을 해제했어'; };
    b.append(n, x); $('nvForm').hidden = true;
  } else {
    const c = document.createElement('button'); c.className = 'txt'; c.textContent = '연결';
    c.onclick = () => { $('nvForm').hidden = false; $('nvUser').focus(); $('cMsg').textContent = nvS.err === 'AUTH' ? '네이버 전용 비번이 더 이상 안 먹어. 다시 연결해줘' : ''; };
    b.appendChild(c);
  }
}
async function nvLogin() {
  const m = $('cMsg'), user = $('nvUser').value.trim(), pass = $('nvPass').value.trim();
  if (!user || !pass) { m.textContent = '아이디와 전용 비밀번호를 둘 다 넣어줘'; return; }
  m.textContent = '네이버 연결 중…';
  const r = await window.api.nvLogin({ user, pass });
  $('nvPass').value = '';
  if (r.ok) { m.textContent = r.saved ? `네이버 연결됐어 (캘린더 ${r.cals}개)` : '연결됐어. 이 PC는 로그인 저장이 안 돼서 재시작하면 다시 연결해야 해'; return; }
  m.textContent = r.error === 'AUTH' ? '아이디나 전용 비밀번호가 안 맞아. 네이버 로그인 비번이 아니라 애플리케이션 비밀번호야' : r.error === 'FORMAT' ? '아이디 형식을 확인해줘' : r.error === 'NOCAL' ? '네이버 캘린더를 못 찾았어' : r.error === 'NET' ? '연결 실패. 인터넷을 확인해줘' : '연결 실패 (' + r.error + ')';
}
async function wlLogin() {
  const pin = $('wlPin').value, m = $('cMsg');
  if (!/^\d{6}$/.test(pin)) { m.textContent = '숫자 6자리를 입력해줘'; return; }
  m.textContent = '연결 중…';
  const r = await window.api.wlLogin(pin);
  $('wlPin').value = '';
  if (r.ok) { m.textContent = r.saved ? '전산 연결됐어' : '연결됐어. 이 PC는 로그인 저장이 안 돼서 재시작하면 다시 연결해야 해'; return; }
  m.textContent = r.error === 'BADPIN' ? `비번이 틀렸어 (남은 시도 ${r.left ?? 0}번)` : r.error === 'LOCKED' ? '시도 횟수 초과. 10분 뒤에 다시 해줘' : r.error === 'BUSY' ? '전산이 잠깐 막혔어. 조금 뒤에 다시' : '연결 실패. 인터넷을 확인해줘';
}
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
  return allEv().filter((e) => e.date === k).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

function drawGrid() {
  const g = $('grid'); g.textContent = '';
  const first = new Date(cur.getFullYear(), cur.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const tk = key(new Date()), sk = key(sel);
  const map = {};
  allEv().forEach((e) => { (map[e.date] = map[e.date] || []).push(e); });
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = key(d);
    const b = document.createElement('button');
    b.className = 'd';
    if (d.getMonth() !== cur.getMonth()) b.classList.add('o');
    const hn = holOf(k);
    if (d.getDay() === 0 || hn) b.classList.add('su');
    if (d.getDay() === 6 && !hn) b.classList.add('sa');
    if (k === tk) b.classList.add('td');
    if (k === sk) b.classList.add('sel');
    const list = (map[k] || []).sort((a, c) => (a.time || '').localeCompare(c.time || ''));
    b.setAttribute('aria-label', `${d.getMonth() + 1}월 ${d.getDate()}일${hn ? ' ' + hn : ''}${list.length ? ' 일정 ' + list.length + '건' : ''}`);
    if (hn) b.title = hn;
    const n = document.createElement('span'); n.className = 'n'; n.textContent = d.getDate(); b.appendChild(n);
    if (hn) { const h = document.createElement('span'); h.className = 'ev hol'; h.textContent = hn; b.appendChild(h); }
    if (list.length) {
      b.appendChild(document.createElement('i'));
      list.slice(0, hn ? 2 : 3).forEach((e) => {
        const s = document.createElement('span'); s.className = 'ev' + (e.src === 'wl' ? ' wl' + (e.aud !== 'me' ? ' sh' : '') : e.src === 'nv' ? ' nv' : e.src === 'kk' ? ' kk' : e.src === 'g' ? ' g' : '');
        const mk = document.createElement('em'); mk.textContent = e.src === 'wl' ? '★' : '●'; s.append(mk, document.createTextNode((e.time ? e.time + ' ' : '') + e.title)); b.appendChild(s);
      });
      if (list.length > (hn ? 2 : 3)) { const s = document.createElement('span'); s.className = 'ev more'; s.textContent = `+${list.length - (hn ? 2 : 3)}`; b.appendChild(s); }
    }
    b.onclick = () => { sel = d; if (d.getMonth() !== cur.getMonth()) cur = new Date(d.getFullYear(), d.getMonth(), 1); draw(); };
    b.dataset.k = k;
    g.appendChild(b);
  }
}

function drawSide() {
  $('selT').textContent = `${sel.getMonth() + 1}월 ${sel.getDate()}일 ${WK[sel.getDay()]}요일`;
  if (holOf(key(sel))) { const h = document.createElement('span'); h.style.color = 'var(--sun)'; h.textContent = ' · ' + holOf(key(sel)); $('selT').appendChild(h); }
  const l = $('list'); l.textContent = '';
  const list = evOf(key(sel));
  if (!list.length) { const p = document.createElement('div'); p.className = 'empty'; p.textContent = '일정 없음'; l.appendChild(p); return; }
  list.forEach((e) => {
    const r = document.createElement('div'); r.className = 'e';
    const t = document.createElement('span'); t.className = 't'; t.textContent = e.time || '종일';
    const ti = document.createElement('span'); ti.className = 'ti'; ti.textContent = e.title; ti.title = e.title;
    r.append(t, ti);
    if (e.src === 'wl') {
      const bd = document.createElement('span'); bd.className = 'bd' + (e.aud !== 'me' ? ' sh' : '');
      bd.textContent = '전산·' + ((AUD[e.aud] || [e.aud])[0]); bd.title = '작성: ' + (e.by || '');
      r.appendChild(bd);
    }
    if (e.src === 'g') {
      const bd = document.createElement('span'); bd.className = 'bd g'; bd.textContent = (gS.accts || []).length > 1 ? 'G·' + gShort(e.acct) : '구글'; bd.title = e.acct + ' · ' + (e.cal || '') + (e.recurring ? ' · 반복 일정' : '');
      r.appendChild(bd);
    }
    if (e.src === 'kk') {
      const bd = document.createElement('span'); bd.className = 'bd kk'; bd.textContent = '카카오'; bd.title = e.recurring ? '반복 일정' : e.kind === 'USER' ? '톡캘린더' : '구독·공유 일정';
      r.appendChild(bd);
    }
    if (e.src === 'nv') {
      const bd = document.createElement('span'); bd.className = 'bd nv'; bd.textContent = '네이버'; bd.title = (e.cal || '') + (e.recurring ? ' · 반복 일정' : '');
      r.appendChild(bd);
    }
    if ((e.src !== 'wl' || e.mine) && !(e.src === 'nv' && e.recurring) && !(e.src === 'g' && !e.write) && !(e.src === 'kk' && !e.write)) {
      const x = document.createElement('button'); x.textContent = '✕'; x.setAttribute('aria-label', e.title + ' 삭제');
      x.onclick = async () => {
        if (e.src === 'g') {
          if (!(await ask(['구글 일정 ', { b: e.title }, e.recurring ? ' 이 날짜 것만 삭제할까? 폰 구글 캘린더에서도 지워져.' : ' 삭제할까? 폰 구글 캘린더에서도 지워져.'], '삭제'))) return;
          const res = await window.api.gDelete(e.gid);
          if (res.error) { $('hint').className = 'err'; $('hint').textContent = '구글 삭제 실패. 인터넷을 확인해줘'; }
          return;
        }
        if (e.src === 'kk') {
          if (!(await ask(['카카오 일정 ', { b: e.title }, ' 삭제할까? 폰 톡캘린더에서도 지워져.'], '삭제'))) return;
          const res = await window.api.kkDelete(e.kid);
          if (res.error) { $('hint').className = 'err'; $('hint').textContent = '카카오 삭제 실패. 인터넷을 확인해줘'; }
          return;
        }
        if (e.src === 'nv') {
          if (!(await ask(['네이버 일정 ', { b: e.title }, ' 삭제할까? 폰 네이버 캘린더에서도 지워져.'], '삭제'))) return;
          const res = await window.api.nvDelete(e.href);
          if (res.error) { $('hint').className = 'err'; $('hint').textContent = '네이버 삭제 실패. 인터넷을 확인해줘'; }
          return;
        }
        if (e.src === 'wl') {
          const ok = await ask(e.aud !== 'me' ? ['전산 일정 ', { b: e.title }, ' 삭제할까? 공유된 일정이라 다른 사람 화면에서도 사라져.'] : ['전산 일정 ', { b: e.title }, ' 삭제할까?'], '삭제');
          if (!ok) return;
          const res = await window.api.wlDelete(e.wid);
          if (res.error) { $('hint').className = 'err'; $('hint').textContent = '전산 삭제 실패. 인터넷을 확인해줘'; }
          return;
        }
        events = events.filter((o) => o.id !== e.id); persist(); draw();
      };
      r.appendChild(x);
    }
    l.appendChild(r);
  });
}

function drawBiz() {
  const y = cur.getFullYear(), m = cur.getMonth(), now = new Date(), tk = key(now);
  let total = 0, done = 0;
  for (let d = new Date(y, m, 1); d.getMonth() === m; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0 || d.getDay() === 6 || holOf(key(d))) continue;
    total++; if (key(d) <= tk) done++;
  }
  const isCur = y === now.getFullYear() && m === now.getMonth();
  ['biz', 'biz2'].forEach((id) => {
    const el = $(id); if (!el) return; el.textContent = '';
    const add = (l, v, c) => { const s = document.createElement('span'); s.className = 'bz' + (c ? ' ' + c : ''); const a = document.createElement('i'); a.textContent = l; const b = document.createElement('b'); b.textContent = v; s.append(a, b); el.appendChild(s); };
    add('총 영업일', total + '일');
    if (isCur) { add('현재', done + '일째', 'now'); add('남은 영업일', (total - done) + '일'); }
    el.title = (m + 1) + '월 영업일 (주말·공휴일 제외)';
  });
}
function draw() {
  const dayView = cfg.view === 'day';
  document.body.classList.toggle('day', dayView);
  drawTitle(); drawBiz();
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
async function addPop() {
  const h = $('pHint'), v = $('pq').value;
  if (!popDate) return;
  if (!v.trim()) { h.className = 'err'; h.textContent = '일정을 먼저 입력해줘'; return; }
  const r = parseQuick(v, popDate);
  if (r.error) { h.className = 'err'; h.textContent = r.error; return; }
  if (!(await submit(r, h))) return;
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

async function addQuick() {
  const v = $('q').value;
  const h = $('hint');
  if (!v.trim()) { h.className = 'err'; h.textContent = '일정을 먼저 입력해줘'; return; }
  const r = parseQuick(v, sel);
  if (r.error) { h.className = 'err'; h.textContent = r.error; return; }
  const toWl = tgt === 'wl' && wlS.connected, toNv = tgt === 'nv' && nvS.connected, toKk = tgt === 'kk' && kkS.connected, toG = tgt.startsWith('g:');
  if (!(await submit(r, h))) return;
  sel = day0(r.d); cur = new Date(sel.getFullYear(), sel.getMonth(), 1);
  $('q').value = '';
  h.className = ''; h.textContent = `${r.d.getMonth() + 1}/${r.d.getDate()}(${WK[r.d.getDay()]})${r.time ? ' ' + r.time : ''} ${toWl ? '전산에 ' : toNv ? '네이버에 ' : toKk ? '카카오에 ' : toG ? '구글에 ' : ''}추가됨`;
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
  document.body.classList.toggle('frz', !!cfg.freeze);
  $('bFrz').setAttribute('aria-pressed', String(!!cfg.freeze));
  $('bFrz').title = cfg.freeze ? '완전 잠금 해제' : '완전 잠금: 클릭·수정 불가';
  if (cfg.freeze) { $('set').classList.remove('on'); hidePop(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }
  $('bLock').setAttribute('aria-pressed', String(!!cfg.lock));
  $('bLock').title = cfg.lock ? '잠금 해제' : '잠금: 위치 고정 + 맨 뒤로';
  $('lockArc').setAttribute('d', cfg.lock ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 8 0');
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
document.addEventListener('pointerdown', (e) => { if (popDate && !e.target.closest('#pop') && !e.target.closest('#dlg')) hidePop(); });
$('prev').onclick = () => move(-1);
$('next').onclick = () => move(1);
$('bToday').onclick = () => { hidePop(); sel = day0(new Date()); cur = new Date(sel.getFullYear(), sel.getMonth(), 1); draw(); };
$('bView').onclick = () => window.api.setCfg({ view: cfg.view === 'day' ? 'month' : 'day' });
function tab(v) { seg('sTab', v); document.querySelectorAll('.pg').forEach((g) => g.classList.toggle('on', g.dataset.p === v)); }
$('sTab').onclick = (e) => { if (e.target.dataset.v) tab(e.target.dataset.v); };
$('bLock').onclick = () => window.api.setCfg({ lock: !cfg.lock });
$('bFrz').onclick = () => window.api.setCfg({ freeze: !cfg.freeze });
let frzOver = null;
document.addEventListener('mousemove', (e) => { if (!cfg.freeze) { frzOver = null; return; } const o = !!(e.target && e.target.closest && e.target.closest('#bFrz')); if (o !== frzOver) { frzOver = o; window.api.frzHover(o); } });
document.addEventListener('mouseleave', () => { if (cfg.freeze && frzOver) { frzOver = false; window.api.frzHover(false); } });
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
  const el = $('sWall'); let on = false;
  const show = (v) => { el.value = String(v); $('sWallV').textContent = v + '%'; };
  window.api.onWallVal(show);
  el.addEventListener('pointerdown', (e) => {
    const r = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientX - r.left - 9) / Math.max(1, r.width - 18)));
    const v = Math.round(40 + f * 60);
    on = true; el.setPointerCapture(e.pointerId); e.preventDefault(); show(v);
    window.api.dragStart('wall', { val: v, track: Math.max(1, r.width - 18) });
  });
  const end = (e) => { if (!on) return; on = false; try { el.releasePointerCapture(e.pointerId); } catch (_) {} window.api.dragEnd(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
  el.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!d) return;
    e.preventDefault(); e.stopPropagation();
    const v = Math.max(40, Math.min(100, (+el.value || 85) + d)); show(v); window.api.setCfg({ wallScale: v });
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
  const g = $('grip'); let on = false;
  g.addEventListener('pointerdown', (e) => { on = true; g.setPointerCapture(e.pointerId); e.preventDefault(); window.api.dragStart('grip', {}); });
  const end = (e) => { if (!on) return; on = false; try { g.releasePointerCapture(e.pointerId); } catch (_) {} window.api.dragEnd(); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end); g.addEventListener('lostpointercapture', end);
})();
$('sTheme').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ theme: e.target.dataset.v }); };
$('sAuto').onclick = (e) => { if (e.target.dataset.v) window.api.setCfg({ autostart: e.target.dataset.v === '1' }); };
$('sUpd').onclick = async () => { $('sUpd').textContent = '확인 중…'; await window.api.checkUpdate(); $('sUpd').textContent = '최신 상태면 그대로, 새 버전이면 곧 재시작'; setTimeout(() => { $('sUpd').textContent = '지금 확인'; }, 4000); };
$('sTest').onclick = () => window.api.testAlarm();
$('sHide').onclick = () => { $('set').classList.remove('on'); window.api.hide(); };
document.addEventListener('keydown', (e) => {
  if (cfg.freeze) { e.preventDefault(); return; }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'ArrowLeft') move(-1);
  else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'Escape') $('set').classList.remove('on');
});
let wheelLock = 0;
$('calwrap').addEventListener('wheel', (e) => {
  if (cfg.freeze) return;
  const now = Date.now(); if (now - wheelLock < 250) return; wheelLock = now;
  move(e.deltaY > 0 ? 1 : -1);
}, { passive: true });
setInterval(() => {
  const k = key(new Date());
  if (k !== lastToday) { lastToday = k; draw(); } else drawTitle();
}, 1000);

window.api.onCfg(applyCfg);
if (window.api.onOpenSet) window.api.onOpenSet(() => { hidePop(); tab('view'); $('set').classList.add('on'); });
window.api.onTone((t) => { tone = t ? t.tone : null; busy = !!(t && t.busy); applyLook(cfg.bgOpacity); });
$('wlGo').onclick = wlLogin;
$('wlPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') wlLogin(); e.stopPropagation(); });
const setWl = (st) => { wlS = st || { connected: false, me: null, events: [] }; drawTg(); drawWl(); draw(); };
window.api.onWl(setWl);
const setKk = (st) => { kkS = st || { connected: false, events: [] }; drawTg(); drawKk(); draw(); };
const setNv = (st) => { nvS = st || { connected: false, events: [] }; drawTg(); drawNv(); draw(); };
window.api.onNv(setNv);
const setG = (st) => { gS = st || { accts: [], events: [] }; drawTg(); drawG(); draw(); };
window.api.onG(setG);
if (window.api.onKk) window.api.onKk(setKk);
if (window.api.onHol) window.api.onHol((h) => { hol = h || {}; draw(); });
if (window.api.onEvents) window.api.onEvents((l) => { events = l || []; draw(); });
$('gAddBtn').onclick = gAddClick;
$('nvGo').onclick = nvLogin;
$('nvHelp').onclick = () => window.api.openUrl('naverSec');
['nvUser', 'nvPass'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') nvLogin(); e.stopPropagation(); }));
window.api.init().then((r) => { events = r.events || []; hol = r.hol || {}; pref = typeof r.cfg.tgt === 'string' ? r.cfg.tgt : 'local'; applyCfg(r.cfg); $('ver').textContent = 'v' + r.ver; setWl(r.wl); setNv(r.nv); setG(r.g); setKk(r.kk); });
if (typeof module !== 'undefined') module.exports = { parseQuick };
