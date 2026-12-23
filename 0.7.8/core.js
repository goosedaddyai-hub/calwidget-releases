const { app, BrowserWindow, ipcMain, Tray, Menu, screen, nativeImage, desktopCapturer, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const CALW = global.CALW;
const FEED = process.env.CALW_FEED || 'https://raw.githubusercontent.com/goosedaddyai-hub/calwidget-releases/main/';

let win, tray, alertWin, cfg, events;
let pinBottom = null;
let clearView = null;
let deskAbove = null, deskTop = null, deskRaised = false, fgShell = null;

const BW = 340, BH = 530, MINW = 220, MAXW = 1000;
const clampW = (w) => Math.max(MINW, Math.min(MAXW, Math.round(Number(w) || BW)));
const DEF = { mode: 'desktop', w: 340, bgOpacity: 90, halo: 'auto', lock: false, wallScale: 85, wx: null, wy: null, autoTone: false, textColor: 'theme', theme: 'dark', alarmTime: '09:30', alarmDays: 1, autostart: true, x: null, y: null, view: 'month' };

const file = (n) => path.join(app.getPath('userData'), n);
function load(n, d) { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return d; } }
function save(n, o) {
  const t = file(n) + '.tmp';
  fs.writeFileSync(t, JSON.stringify(o));
  fs.renameSync(t, file(n));
}

function deskTick() {
  if (!deskAbove || !deskTop || !win || win.isDestroyed()) return;
  try {
    const want = (cfg.lock || cfg.freeze) && win.isVisible();
    if (!want) { if (deskRaised) { deskRaised = false; deskTop(false); if (back() && pinBottom) pinBottom(true); } return; }
    if (!deskRaised) { if (deskAbove()) { deskRaised = true; deskTop(true); } return; }
    if (!fgShell()) { deskRaised = false; deskTop(false); if (pinBottom) pinBottom(true); }
  } catch (e) { deskAbove = null; }
}
function setupPin() {
  if (process.platform !== 'win32') return;
  try {
    const koffi = require(path.join(CALW.bundled, 'node_modules', 'koffi'));
    const u = koffi.load('user32.dll');
    const SetWindowPos = u.func('bool SetWindowPos(uintptr_t hWnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)');
    pinBottom = (force) => {
      if (!win || win.isDestroyed()) return;
      if (deskRaised && force !== true) return;
      const h = win.getNativeWindowHandle();
      const hwnd = h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0));
      SetWindowPos(hwnd, 1, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
    };
    try {
      const GetForegroundWindow = u.func('uintptr_t GetForegroundWindow()');
      const GetClassNameA = u.func('int GetClassNameA(uintptr_t hWnd, void *buf, int n)');
      clearView = () => {
        if (!win || win.isDestroyed()) return false;
        const fg = BigInt(GetForegroundWindow());
        if (!fg) return true;
        const h = win.getNativeWindowHandle();
        const me = h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0));
        if (fg === me) return true;
        const b = Buffer.alloc(64); const n = GetClassNameA(fg, b, 63);
        const cls = b.toString('latin1', 0, Math.max(0, n));
        return cls === 'Progman' || cls === 'WorkerW';
      };
      // Win+D(바탕화면 보기): 셸이 바탕화면 창을 맨 위로 올려 위젯을 덮는다 → 잠금 중이면 그 위로 다시 올린다
      const GetTopWindow = u.func('uintptr_t GetTopWindow(uintptr_t h)');
      const GetWindow = u.func('uintptr_t GetWindow(uintptr_t h, uint32_t cmd)');
      const FindWindowExA = u.func('uintptr_t FindWindowExA(uintptr_t p, uintptr_t c, str cls, str title)');
      const IsWindowVisible = u.func('bool IsWindowVisible(uintptr_t h)');
      const own = () => { const h = win.getNativeWindowHandle(); return h.length >= 8 ? h.readBigUInt64LE(0) : BigInt(h.readUInt32LE(0)); };
      deskAbove = () => {
        if (!win || win.isDestroyed()) return false;
        const me = own(); let h = GetTopWindow(0);
        for (let i = 0; i < 800 && h && BigInt(h); i++) {
          if (BigInt(h) === me) return false;
          if (IsWindowVisible(h) && BigInt(FindWindowExA(h, 0, 'SHELLDLL_DefView', null))) return true;
          h = GetWindow(h, 2);
        }
        return false;
      };
      deskTop = (on) => { if (!win || win.isDestroyed()) return; SetWindowPos(own(), on ? -1 : -2, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010); };
      fgShell = () => {
        const fg = BigInt(GetForegroundWindow());
        if (!fg || fg === own()) return true;
        const b = Buffer.alloc(96); const n = GetClassNameA(fg, b, 95);
        const cls = b.toString('latin1', 0, Math.max(0, n));
        return /^(Progman|WorkerW|Shell_TrayWnd|Shell_SecondaryTrayWnd|NotifyIconOverflowWindow|TopLevelWindowForOverflowXamlIsland|XamlExplorerHostIslandWindow|Windows\.UI\.Core\.CoreWindow|tooltips_class32|#32768)$/.test(cls);
      };
    } catch (e) { clearView = null; }
  } catch (e) { pinBottom = null; }
}

let toneState = '', toneBusy = false, lastBusy = false, lastTone = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function setTone(t) {
  const k = JSON.stringify(t);
  if (k !== toneState) { toneState = k; if (win && !win.isDestroyed()) win.webContents.send('tone', t); }
}
async function sampleTone() {
  if (!win || win.isDestroyed() || !win.isVisible() || toneBusy) return;
  if (cfg.autoTone === false || cfg.bgOpacity >= 60) { lastBusy = false; lastTone = null; setTone(null); return; }
  if (cfg.mode !== 'top') {
    let ok = false;
    try { ok = !!(clearView && clearView()); } catch (e) { ok = false; }
    if (!ok) { if (!clearView && toneState) { lastBusy = false; setTone(null); } return; }
  }
  toneBusy = true;
  const protect = process.platform === 'win32';
  try {
    if (protect) { win.setContentProtection(true); await sleep(150); }
    const b = win.getBounds();
    const d = screen.getDisplayMatching(b);
    const tw = 320, th = Math.max(1, Math.round(320 * d.size.height / d.size.width));
    const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: tw, height: th } });
    const src = srcs.find((x) => String(x.display_id) === String(d.id)) || srcs[0];
    const img = src.thumbnail, sz = img.getSize(), bmp = img.toBitmap();
    const fx = sz.width / d.bounds.width, fy = sz.height / d.bounds.height;
    const x0 = Math.max(0, Math.floor((b.x - d.bounds.x) * fx)), x1 = Math.min(sz.width, Math.ceil((b.x + b.width - d.bounds.x) * fx));
    const y0 = Math.max(0, Math.floor((b.y - d.bounds.y) * fy)), y1 = Math.min(sz.height, Math.ceil((b.y + b.height - d.bounds.y) * fy));
    let sum = 0, sq = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * sz.width + x) * 4; const l = 0.114 * bmp[i] + 0.587 * bmp[i + 1] + 0.299 * bmp[i + 2];
      sum += l; sq += l * l; n++;
    }
    if (n) {
      const lum = sum / n, sd = Math.sqrt(Math.max(0, sq / n - lum * lum));
      lastBusy = sd > (lastBusy ? 34 : 46);
      lastTone = lum > (lastTone === 'light' ? 115 : 150) ? 'light' : 'dark';
      setTone({ tone: lastTone, busy: lastBusy });
    }
  } catch (e) { setTone(null); }
  if (protect && win && !win.isDestroyed()) win.setContentProtection(false);
  toneBusy = false;
}

const back = () => cfg.mode !== 'top' || !!cfg.lock || !!cfg.freeze;
let applying = false;
const clampScale = (v) => Math.max(40, Math.min(100, Math.round(Number(v) || 85)));
function wallGeom() {
  const disp = (cfg.wx != null && cfg.wy != null) ? screen.getDisplayNearestPoint({ x: cfg.wx + 20, y: cfg.wy + 20 }) : screen.getDisplayMatching(win.getBounds());
  const wa = disp.workArea;
  const sc = clampScale(cfg.wallScale) / 100;
  const w = Math.round(wa.width * sc), h = Math.round(wa.height * sc);
  let x = cfg.wx, y = cfg.wy;
  if (x == null || y == null || sc === 1 || cfg.wcenter || cfg.wAuto !== false) { x = wa.x + Math.round((wa.width - w) / 2); y = wa.y + Math.round((wa.height - h) / 2); }
  x = Math.max(wa.x, Math.min(wa.x + wa.width - w, x)); y = Math.max(wa.y, Math.min(wa.y + wa.height - h, y));
  return { x, y, w, h, z: Math.max(0.6, Math.min(2.2, w / 1600)) };
}
let drag = null;
function dragTick() {
  if (!drag || !win || win.isDestroyed()) return;
  const c = screen.getCursorScreenPoint();
  if (drag.kind === 'grip') {
    const wa = screen.getDisplayMatching(win.getBounds()).workArea;
    const nw = Math.min(clampW(drag.sw + (c.x - drag.sx)), Math.floor((wa.height - 16) * BW / BH));
    if (nw === drag.last) return; drag.last = nw;
    win.setBounds({ x: drag.x, y: drag.y, width: nw, height: Math.round(nw * BH / BW) });
    win.webContents.setZoomFactor(nw / BW);
  } else {
    const v = clampScale(drag.sv + (c.x - drag.sx) / drag.tw * 60);
    if (v === drag.last) return; drag.last = v;
    cfg.wallScale = v;
    const g = wallGeom();
    win.setBounds({ x: g.x, y: g.y, width: g.w, height: g.h });
    win.webContents.setZoomFactor(g.z);
    win.webContents.send('wallVal', v);
  }
}
function endDrag() {
  if (!drag) return;
  clearInterval(drag.t); clearTimeout(drag.guard);
  const k = drag.kind; drag = null;
  if (k === 'grip' && win && !win.isDestroyed()) cfg.w = clampW(win.getBounds().width);
  save('config.json', cfg);
  setTimeout(() => { applying = false; applyMode(); }, 50);
}
function applyMode() {
  if (!win) return;
  const m = cfg.mode;
  win.setAlwaysOnTop(m === 'top' && !cfg.lock && !cfg.freeze, 'floating');
  deskRaised = false;
  try { win.setIgnoreMouseEvents(!!cfg.freeze, { forward: true }); } catch (e) { /* not supported */ }
  if (m === 'wall') {
    const g = wallGeom();
    cfg.wx = g.x; cfg.wy = g.y; cfg.wcenter = false;
    applying = true;
    win.setBounds({ x: g.x, y: g.y, width: g.w, height: g.h });
    win.webContents.setZoomFactor(g.z);
    setTimeout(() => { applying = false; }, 300);
  } else {
    const d = screen.getPrimaryDisplay().workArea;
    const w = Math.min(clampW(cfg.w), Math.floor((d.height - 16) * BW / BH)), h = Math.round(w * BH / BW), z = w / BW;
    let x = cfg.x, y = cfg.y;
    const vis = x != null && screen.getAllDisplays().some((s) => x >= s.bounds.x - 50 && x < s.bounds.x + s.bounds.width - 60 && y >= s.bounds.y - 10 && y < s.bounds.y + s.bounds.height - 60);
    if (!vis) { x = d.x + d.width - w - 24; y = d.y + 24; }
    win.setBounds({ x, y, width: w, height: h });
    win.webContents.setZoomFactor(z);
  }
  win.setMovable(!cfg.lock && !cfg.freeze);
  if (back() && pinBottom) pinBottom();
  win.webContents.send('cfg', cfg);
  setTimeout(sampleTone, 400);
}

function createWin() {
  win = new BrowserWindow({
    width: 340, height: 530, frame: false, transparent: true, resizable: false, maximizable: false,
    skipTaskbar: true, show: false, hasShadow: false, backgroundColor: '#00000000',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { applyMode(); win.showInactive(); if (back() && pinBottom) pinBottom(); });
  win.on('blur', () => { if (back() && pinBottom) pinBottom(); });
  win.on('focus', () => { if ((cfg.lock || cfg.freeze) && pinBottom) { pinBottom(); setTimeout(() => { if ((cfg.lock || cfg.freeze) && pinBottom) pinBottom(); }, 60); } });
  win.on('minimize', () => { if (back()) setTimeout(() => { win.restore(); if (pinBottom) pinBottom(); }, 150); });
  win.on('moved', () => {
    if (applying) return;
    const b = win.getBounds();
    if (cfg.mode === 'wall') {
      const nd = screen.getDisplayMatching(b);
      const od = screen.getDisplayNearestPoint({ x: (cfg.wx ?? b.x) + 20, y: (cfg.wy ?? b.y) + 20 });
      const full = (Number(cfg.wallScale) || 85) >= 100;
      if (nd.id !== od.id || full) {
        cfg.wx = nd.workArea.x; cfg.wy = nd.workArea.y; cfg.wcenter = true; cfg.wAuto = true;
        save('config.json', cfg); applyMode(); return;
      }
      cfg.wx = b.x; cfg.wy = b.y; cfg.wAuto = false;
    } else { cfg.x = b.x; cfg.y = b.y; } save('config.json', cfg); sampleTone();
  });
  win.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('거위 캘린더');
  const setMode = (m) => () => { cfg.mode = m; save('config.json', cfg); applyMode(); buildMenu(); };
  const buildMenu = () => tray.setContextMenu(Menu.buildFromTemplate([
    { label: '달력 보이기', click: () => { win.show(); } },
    { label: '숨기기', click: () => win.hide() },
    { label: '설정', click: () => { if (cfg.freeze) { cfg.freeze = false; save('config.json', cfg); applyMode(); buildMenu(); win.webContents.send('cfg', cfg); } win.show(); win.focus(); win.webContents.send('openSet'); } },
    { type: 'separator' },
    { label: '바탕화면에 붙이기', type: 'radio', checked: cfg.mode === 'desktop', click: setMode('desktop') },
    { label: '항상 맨 위', type: 'radio', checked: cfg.mode === 'top', click: setMode('top') },
    { label: '배경 전체 달력', type: 'radio', checked: cfg.mode === 'wall', click: setMode('wall') },
    { type: 'separator' },
    { label: '완전 잠금 (클릭·수정 불가)', type: 'checkbox', checked: !!cfg.freeze, click: () => { cfg.freeze = !cfg.freeze; save('config.json', cfg); applyMode(); buildMenu(); } },
    { type: 'separator' },
    { label: '종료', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  buildMenu();
  tray.on('click', () => { win.isVisible() ? win.focus() : win.show(); });
  tray.refresh = buildMenu;
}

const WL_URL = 'https://omobnyadnsbhtapqlxqx.supabase.co/rest/v1/rpc/';
const WL_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9tb2JueWFkbnNiaHRhcHFseHF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1OTU4NTMsImV4cCI6MjEwODE3MTg1M30.XA8AOneC8O15WC6lxEbXYf40lOqbPErkRax-3e-_fBI';
const wl = { token: null, me: null, events: [], at: 0, err: null, busy: false };
const canEnc = () => { try { return safeStorage.isEncryptionAvailable(); } catch (e) { return false; } };
function wlLoad() {
  const j = load('worklog.json', null);
  if (!j || !j.t || !canEnc()) return;
  try { wl.token = safeStorage.decryptString(Buffer.from(j.t, 'base64')); wl.me = j.me || null; wl.events = Array.isArray(j.events) ? j.events : []; } catch (e) { wl.token = null; }
}
function wlSave() {
  if (!wl.token || !canEnc()) { try { fs.rmSync(file('worklog.json')); } catch (e) { /* none */ } return; }
  save('worklog.json', { t: safeStorage.encryptString(wl.token).toString('base64'), me: wl.me, events: wl.events });
}
const wlState = () => ({ connected: !!wl.token, me: wl.me, events: wl.token ? wl.events : [], err: wl.err, at: wl.at });
function wlPush() { if (win && !win.isDestroyed()) win.webContents.send('wl', wlState()); }
async function rpc(fn, body) {
  const r = await fetch(WL_URL + fn, { method: 'POST', headers: { apikey: WL_KEY, Authorization: 'Bearer ' + WL_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  let j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
  if (!r.ok) { const e = new Error((j && j.message) || ('HTTP ' + r.status)); e.code = (j && j.message) || 'HTTP'; throw e; }
  return j;
}
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function wlSync() {
  if (!wl.token || wl.busy) return;
  wl.busy = true;
  try {
    const n = new Date();
    const r = await rpc('api_widget_events', { p_wtoken: wl.token, p_from: ymd(new Date(n.getFullYear(), n.getMonth() - 2, 1)), p_to: ymd(new Date(n.getFullYear() + 1, n.getMonth() + 1, 0)) });
    wl.me = r.me || wl.me; wl.events = Array.isArray(r.events) ? r.events : []; wl.at = Date.now(); wl.err = null;
    wlSave();
  } catch (e) {
    if (e.code === 'AUTH') { wl.token = null; wl.me = null; wl.events = []; wl.err = 'AUTH'; wlSave(); } else wl.err = 'NET';
  }
  wl.busy = false;
  wlPush();
}

const caldav = require(path.join(__dirname, 'caldav.js'));
const NV_BASE = process.env.CALW_NVBASE || 'https://caldav.calendar.naver.com';
const nv = { user: null, pass: null, cals: [], events: [], err: null, busy: false };
function nvLoad() {
  const j = load('naver.json', null);
  if (!j || !j.c || !canEnc()) return;
  try { const c = JSON.parse(safeStorage.decryptString(Buffer.from(j.c, 'base64'))); nv.user = c.user; nv.pass = c.pass; nv.cals = j.cals || []; nv.events = j.events || []; } catch (e) { nv.user = nv.pass = null; }
}
function nvSave() {
  if (!nv.user || !canEnc()) { try { fs.rmSync(file('naver.json')); } catch (e) { /* none */ } return; }
  save('naver.json', { c: safeStorage.encryptString(JSON.stringify({ user: nv.user, pass: nv.pass })).toString('base64'), cals: nv.cals, events: nv.events });
}
const nvState = () => ({ connected: !!nv.user, user: nv.user, cals: nv.cals.map((c) => c.name), events: nv.user ? nv.events : [], err: nv.err });
function nvPush() { if (win && !win.isDestroyed()) win.webContents.send('nv', nvState()); }
function nvRange() { const n = new Date(); return [new Date(n.getFullYear(), n.getMonth() - 2, 1), new Date(n.getFullYear() + 1, n.getMonth() + 1, 0, 23, 59, 59)]; }
async function nvSync() {
  if (!nv.user || nv.busy) return;
  nv.busy = true;
  try {
    const [from, to] = nvRange(); const all = [];
    for (const c of nv.cals) { try { all.push(...await caldav.listEvents(c, nv.user, nv.pass, from, to)); } catch (e) { if (e.code === 'AUTH' || e.code === 'NET') throw e; } }
    nv.events = all; nv.err = null; nvSave();
  } catch (e) {
    if (e.code === 'AUTH') { nv.user = nv.pass = null; nv.cals = []; nv.events = []; nv.err = 'AUTH'; nvSave(); } else nv.err = 'NET';
  }
  nv.busy = false;
  nvPush();
}

const http = require('http');
const G_CID = '96782276587-mq50ckd4n3ajgemft73if3ads6e1rkl8.apps.googleusercontent.com';
const G_PROXY = 'https://omobnyadnsbhtapqlxqx.supabase.co/functions/v1/calw-google-token';
const G_SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const G_DRIVE = 'https://www.googleapis.com/auth/drive.appdata';
const G_API = 'https://www.googleapis.com/calendar/v3/';
const g = { accts: [], busy: false, main: null };
const p2 = (n) => String(n).padStart(2, '0');
const b64u = (b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function gLoad() {
  const j = load('google.json', null);
  if (!j || !j.c || !canEnc()) return;
  try {
    const list = JSON.parse(safeStorage.decryptString(Buffer.from(j.c, 'base64')));
    g.accts = list.map((a) => { const c = (j.cache || []).find((x) => x.email === a.email) || {}; return { email: a.email, refresh: a.refresh, since: a.since || 0, drive: !!a.drive, access: null, exp: 0, cals: c.cals || [], events: c.events || [], err: null }; });
    g.main = g.accts.some((a) => a.email === j.main) ? j.main : (g.accts[0] ? g.accts[0].email : null);
  } catch (e) { g.accts = []; }
}
function gSave() {
  if (!g.accts.length || !canEnc()) { try { fs.rmSync(file('google.json')); } catch (e) { /* none */ } return; }
  save('google.json', { main: g.main, c: safeStorage.encryptString(JSON.stringify(g.accts.map((a) => ({ email: a.email, refresh: a.refresh, since: a.since || 0, drive: !!a.drive })))).toString('base64'), cache: g.accts.map((a) => ({ email: a.email, cals: a.cals, events: a.events })) });
}
const gState = () => ({ accts: g.accts.map((a) => ({ email: a.email, err: a.err, cals: a.cals.length, main: dMain() === a })), sync: dState(), events: g.accts.flatMap((a) => (a.err === 'AUTH' ? [] : a.events)) });
function gPush() { if (win && !win.isDestroyed()) win.webContents.send('g', gState()); }
async function gToken(body) {
  let r, j = null;
  try { r = await fetch(G_PROXY, { method: 'POST', headers: { apikey: WL_KEY, Authorization: 'Bearer ' + WL_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); j = await r.json().catch(() => null); }
  catch (e) { const er = new Error('NET'); er.code = 'NET'; throw er; }
  if (!r.ok || !j || !j.access_token) { const er = new Error('TOKEN'); er.code = (j && j.error === 'invalid_grant') ? 'AUTH' : 'TOKEN'; throw er; }
  return j;
}
async function gAccess(a) {
  if (a.access && Date.now() < a.exp - 60000) return a.access;
  const j = await gToken({ grant_type: 'refresh_token', refresh_token: a.refresh });
  a.access = j.access_token; a.exp = Date.now() + (Number(j.expires_in) || 3000) * 1000;
  return a.access;
}
async function gApi(a, method, url, body) {
  const t = await gAccess(a);
  let r;
  try { r = await fetch(url, { method, headers: Object.assign({ Authorization: 'Bearer ' + t }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { const er = new Error('NET'); er.code = 'NET'; throw er; }
  if (r.status === 204) return null;
  const j = await r.json().catch(() => null);
  if (!r.ok) { const er = new Error('API'); er.code = r.status === 401 ? 'AUTH' : 'API'; er.status = r.status; throw er; }
  return j;
}
async function gSyncAcct(a) {
  const [from, to] = nvRange();
  const cl = await gApi(a, 'GET', G_API + 'users/me/calendarList?maxResults=250&minAccessRole=reader');
  a.cals = ((cl && cl.items) || []).filter((c) => c.selected !== false && !c.hidden)
    .map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, write: c.accessRole === 'owner' || c.accessRole === 'writer', primary: !!c.primary }));
  const evs = [];
  for (const c of a.cals) {
    let page = null, n = 0;
    do {
      const u = G_API + 'calendars/' + encodeURIComponent(c.id) + '/events?singleEvents=true&orderBy=startTime&maxResults=2500&timeMin=' + encodeURIComponent(from.toISOString()) + '&timeMax=' + encodeURIComponent(to.toISOString()) + (page ? '&pageToken=' + encodeURIComponent(page) : '');
      let j;
      try { j = await gApi(a, 'GET', u); } catch (e) { if (e.code === 'AUTH' || e.code === 'NET') throw e; break; }
      for (const e of (j && j.items) || []) {
        if (e.status === 'cancelled' || !e.start) continue;
        let date, time = null;
        if (e.start.date) date = e.start.date;
        else { const d = new Date(e.start.dateTime); if (isNaN(d)) continue; date = ymd(d); time = p2(d.getHours()) + ':' + p2(d.getMinutes()); }
        evs.push({ id: a.email + '|' + c.id + '|' + e.id, acct: a.email, calId: c.id, evId: e.id, date, time, title: e.summary || '(제목 없음)', cal: c.name, write: c.write, recurring: !!e.recurringEventId });
      }
      page = j && j.nextPageToken;
    } while (page && ++n < 5);
  }
  a.events = evs; a.err = null;
}
async function gSync() {
  if (!g.accts.length || g.busy) return;
  g.busy = true;
  for (const a of g.accts) { try { await gSyncAcct(a); } catch (e) { a.err = e.code === 'AUTH' ? 'AUTH' : 'NET'; } }
  g.busy = false; gSave(); gPush();
}

// ---- 내 일정 동기화: 메인 구글 계정의 드라이브 앱 전용 숨김 폴더(appDataFolder) ----
const D_NAME = 'calwidget-data.json', D_KEEP = 120 * 86400000;
const ds = { busy: false, again: false, at: 0, err: null, fileId: null, t: null };
const dMain = () => { if (!g.accts.some((a) => a.email === g.main)) g.main = g.accts[0] ? g.accts[0].email : null; return g.accts.find((a) => a.email === g.main) || null; };
function dState() { const a = dMain(); return !a ? { on: false, why: 'NOACCT' } : a.err === 'AUTH' ? { on: false, why: 'AUTH' } : !a.drive ? { on: false, why: 'SCOPE', email: a.email } : { on: !ds.err, why: ds.err, at: ds.at, email: a.email }; }
let tomb = {};
const evSame = (a, b) => a.date === b.date && (a.time || null) === (b.time || null) && a.title === b.title;
const evOk = (e) => e && typeof e.id === 'string' && e.id.length <= 64 && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && (e.time == null || /^\d{2}:\d{2}$/.test(e.time)) && typeof e.title === 'string' && e.title.length <= 300;
function setEvents(list) {
  const old = new Map(events.map((e) => [e.id, e])), now = Date.now(), ids = new Set();
  const next = [];
  for (const e of list) {
    if (!evOk(e) || ids.has(e.id)) continue; ids.add(e.id);
    const o = old.get(e.id);
    next.push({ id: e.id, date: e.date, time: e.time || null, title: e.title, notified: !!e.notified, u: o && evSame(o, e) ? (o.u || now) : now });
    delete tomb[e.id];
  }
  let ch = next.length !== events.length;
  for (const o of events) if (!ids.has(o.id)) { tomb[o.id] = now; ch = true; }
  if (!ch) ch = next.some((e) => { const o = old.get(e.id); return !o || o.u !== e.u; });
  events = next; save('events.json', events); save('tomb.json', tomb);
  return ch;
}
function dMerge(remote) {
  const now = Date.now(); let localCh = false;
  const rEv = new Map(), rTomb = Object.assign({}, (remote && remote.tomb) || {});
  for (const e of (remote && Array.isArray(remote.events) ? remote.events : [])) if (evOk(e)) rEv.set(e.id, e);
  for (const id of Object.keys(rTomb)) {
    const t = Number(rTomb[id]) || 0, i = events.findIndex((e) => e.id === id);
    if (i >= 0 && t < (events[i].u || 0)) continue;
    if (i >= 0) { events.splice(i, 1); localCh = true; }
    if (!(tomb[id] >= t)) tomb[id] = t;
  }
  for (const [id, r] of rEv) {
    const ru = Number(r.u) || 0;
    if ((tomb[id] || 0) >= ru) continue;
    const l = events.find((e) => e.id === id);
    if (!l) { events.push({ id, date: r.date, time: r.time || null, title: r.title, notified: false, u: ru }); delete tomb[id]; localCh = true; }
    else if (ru > (l.u || 0)) { const same = evSame(l, r); l.date = r.date; l.time = r.time || null; l.title = r.title; l.u = ru; if (!same) l.notified = false; localCh = true; }
  }
  for (const id of Object.keys(tomb)) if (now - tomb[id] > D_KEEP) delete tomb[id];
  const out = { v: 1, events: events.map((e) => ({ id: e.id, date: e.date, time: e.time || null, title: e.title, u: e.u || 0 })), tomb };
  const key = (o) => JSON.stringify([[...(o.events || [])].map((e) => [e.id, e.date, e.time || null, e.title, Number(e.u) || 0]).sort((x, y) => (x[0] < y[0] ? -1 : 1)), Object.keys(o.tomb || {}).sort().map((k) => [k, Number(o.tomb[k]) || 0])]);
  const remoteCh = !remote || key(out) !== key({ events: [...rEv.values()], tomb: rTomb });
  return { out, localCh, remoteCh };
}
async function dSync() {
  const a = dMain();
  if (!a || !a.drive || a.err === 'AUTH') { gPush(); return; }
  if (ds.busy) { ds.again = true; return; }
  ds.busy = true;
  try {
    const D = 'https://www.googleapis.com/drive/v3/files';
    if (!ds.fileId || ds.acct !== a.email) {
      const l = await gApi(a, 'GET', D + '?spaces=appDataFolder&fields=files(id,modifiedTime)&orderBy=modifiedTime&pageSize=10&q=' + encodeURIComponent("name='" + D_NAME + "'"));
      ds.fileId = (l && l.files && l.files[0] && l.files[0].id) || null; ds.acct = a.email;
    }
    let remote = null;
    if (ds.fileId) { try { remote = await gApi(a, 'GET', D + '/' + ds.fileId + '?alt=media'); } catch (e) { if (e.status === 404) ds.fileId = null; else throw e; } }
    events.forEach((e) => { if (!e.u) e.u = Date.now(); });
    const m = dMerge(remote);
    if (m.localCh) { save('events.json', events); if (win && !win.isDestroyed()) win.webContents.send('events', events); }
    save('tomb.json', tomb);
    if (m.remoteCh) {
      if (ds.fileId) await gApi(a, 'PATCH', 'https://www.googleapis.com/upload/drive/v3/files/' + ds.fileId + '?uploadType=media', m.out);
      else {
        const t = await gAccess(a), bd = 'calw' + crypto.randomBytes(8).toString('hex');
        const body = '--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name: D_NAME, parents: ['appDataFolder'] }) + '\r\n--' + bd + '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(m.out) + '\r\n--' + bd + '--';
        const r = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'multipart/related; boundary=' + bd }, body });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j || !j.id) { const er = new Error('API'); er.code = 'API'; er.status = r.status; throw er; }
        ds.fileId = j.id;
      }
    }
    ds.err = null; ds.at = Date.now();
  } catch (e) {
    if (e.code === 'AUTH') a.err = 'AUTH';
    ds.err = e.code === 'NET' ? 'NET' : e.code === 'AUTH' ? 'AUTH' : (e.status === 403 ? 'DENIED' : 'API');
  }
  ds.busy = false; gPush();
  if (ds.again) { ds.again = false; setTimeout(dSync, 500); }
}
function dSoon() { clearTimeout(ds.t); ds.t = setTimeout(dSync, 1500); }

// ---- 공휴일(빨간날): 내장 목록 + 구글 공개 '대한민국의 휴일' 달력으로 월 1회 갱신 ----
const HOL_URL = 'https://calendar.google.com/calendar/ical/ko.south_korea%23holiday%40group.v.calendar.google.com/public/basic.ics';
let hol = {};
function holLoad() {
  let seed = {}; try { seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'hol.json'), 'utf8')); } catch (e) { /* none */ }
  const c = load('holidays.json', null);
  hol = Object.assign({}, seed, (c && c.map) || {});
  if (!c || Date.now() - (c.at || 0) > 30 * 86400000) setTimeout(holFetch, 9000);
}
async function holFetch() {
  try {
    const r = await fetch(HOL_URL, { cache: 'no-store' }); if (!r.ok) return;
    const t = (await r.text()).replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n');
    const map = {};
    for (const e of t.split('BEGIN:VEVENT').slice(1)) {
      const f = (k) => { const m = e.match(new RegExp('^' + k + '[^:\\n]*:(.*)$', 'm')); return m ? m[1].trim() : ''; };
      const d = f('DTSTART'); let s = f('SUMMARY').replace(/\\([,;])/g, '$1').slice(0, 30);
      if (!/^\d{8}$/.test(d) || !s || !f('DESCRIPTION').startsWith('공휴일')) continue;
      if (s.startsWith('쉬는 날 ')) s = '대체공휴일(' + s.slice(5) + ')';
      const k = d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8);
      map[k] = map[k] && map[k] !== s ? map[k] + '·' + s : s;
    }
    if (Object.keys(map).length < 20) return;
    save('holidays.json', { at: Date.now(), map }); hol = Object.assign({}, hol, map);
    if (win && !win.isDestroyed()) win.webContents.send('hol', hol);
  } catch (e) { /* offline: keep seed */ }
}

// ---- 카카오 톡캘린더 (계정 1개, 토큰 교환은 서버 프록시) ----
const K_CID = '58c57aea3d89a6186c62306a5f7c1702';
const K_PROXY = 'https://omobnyadnsbhtapqlxqx.supabase.co/functions/v1/calw-kakao-token';
const K_REDIR = 'http://localhost:47815/kakao', K_PORT = 47815;
const K_API = 'https://kapi.kakao.com/v2/api/calendar/';
const kk = { refresh: null, access: null, exp: 0, events: [], err: null, busy: false };
function kkLoad() {
  const j = load('kakao.json', null);
  if (!j || !j.c || !canEnc()) return;
  try { kk.refresh = JSON.parse(safeStorage.decryptString(Buffer.from(j.c, 'base64'))).refresh; kk.events = j.events || []; } catch (e) { kk.refresh = null; }
}
function kkSave() {
  if (!kk.refresh || !canEnc()) { try { fs.rmSync(file('kakao.json')); } catch (e) { /* none */ } return; }
  save('kakao.json', { c: safeStorage.encryptString(JSON.stringify({ refresh: kk.refresh })).toString('base64'), events: kk.events });
}
const kkState = () => ({ connected: !!kk.refresh, events: kk.refresh ? kk.events : [], err: kk.err });
function kkPush() { if (win && !win.isDestroyed()) win.webContents.send('kk', kkState()); }
async function kkToken(body) {
  let r, j = null;
  try { r = await fetch(K_PROXY, { method: 'POST', headers: { apikey: WL_KEY, Authorization: 'Bearer ' + WL_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); j = await r.json().catch(() => null); }
  catch (e) { const er = new Error('NET'); er.code = 'NET'; throw er; }
  if (!r.ok || !j || !j.access_token) { const er = new Error('TOKEN'); er.code = (j && (j.error === 'invalid_grant' || j.error === 'invalid_client')) ? 'AUTH' : 'TOKEN'; throw er; }
  return j;
}
async function kkAccess(force) {
  if (!force && kk.access && Date.now() < kk.exp - 60000) return kk.access;
  const j = await kkToken({ grant_type: 'refresh_token', refresh_token: kk.refresh });
  kk.access = j.access_token; kk.exp = Date.now() + (Number(j.expires_in) || 3000) * 1000;
  if (j.refresh_token) { kk.refresh = j.refresh_token; kkSave(); }
  return kk.access;
}
async function kkApi(method, url, form) {
  for (let i = 0; i < 2; i++) {
    const t = await kkAccess(i === 1);
    let r;
    try { r = await fetch(url, { method, headers: Object.assign({ Authorization: 'Bearer ' + t }, form ? { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' } : {}), body: form ? new URLSearchParams(form).toString() : undefined }); }
    catch (e) { const er = new Error('NET'); er.code = 'NET'; throw er; }
    const j = await r.json().catch(() => null);
    if (r.ok) return j;
    if (r.status === 401 && i === 0) continue;
    const er = new Error('API'); er.code = r.status === 401 ? 'AUTH' : r.status === 403 ? 'PERM' : 'API'; er.status = r.status; er.msg = j && (j.msg || j.message); throw er;
  }
  return null;
}
function kkEv(e) {
  const t = e.time || {}; if (!t.start_at) return null;
  let date, time = null;
  if (t.all_day) date = String(t.start_at).slice(0, 10);
  else { const d = new Date(t.start_at); if (isNaN(d)) return null; date = ymd(d); time = p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { id: 'kk|' + e.id, evId: e.id, date, time, title: e.title || '(제목 없음)', write: e.type === 'USER' && e.is_host !== false && !e.is_recur_event, recurring: !!e.is_recur_event, kind: e.type || '' };
}
async function kkSync() {
  if (!kk.refresh || kk.busy) return;
  kk.busy = true;
  try {
    const [from, to] = nvRange(); const all = [], seen = new Set();
    for (let a = new Date(from); a < to;) {
      const b = new Date(Math.min(a.getTime() + 30 * 86400000, to.getTime()));
      let url = K_API + 'events?limit=1000&from=' + encodeURIComponent(a.toISOString().slice(0, 19) + 'Z') + '&to=' + encodeURIComponent(b.toISOString().slice(0, 19) + 'Z'), n = 0;
      while (url && n++ < 5) {
        const j = await kkApi('GET', url);
        for (const e of (j && j.events) || []) { const v = kkEv(e); if (v && !seen.has(v.id)) { seen.add(v.id); all.push(v); } }
        url = j && j.has_next && /^https:\/\/kapi\.kakao\.com\//.test(String(j.after_url || '')) ? j.after_url : null;
      }
      a = b;
    }
    kk.events = all; kk.err = null; kkSave();
  } catch (e) {
    if (e.code === 'AUTH') { kk.refresh = kk.access = null; kk.events = []; kk.err = 'AUTH'; kkSave(); } else kk.err = e.code === 'PERM' ? 'PERM' : 'NET';
  }
  kk.busy = false; kkPush();
}
let kkFlow = null, kkCancel = null;
function kkLogin() {
  if (kkFlow && kkCancel) kkCancel();
  kkFlow = new Promise((resolve) => {
    const state = b64u(crypto.randomBytes(16)); let fin = false, to = null; const srvs = [];
    const finish = (r) => { if (fin) return; fin = true; clearTimeout(to); setTimeout(() => srvs.forEach((s) => { try { s.close(); } catch (e) { /* closed */ } }), 800); if (kkCancel === cancel) { kkFlow = null; kkCancel = null; } resolve(r); kkPush(); };
    const cancel = () => { srvs.forEach((s) => { try { s.close(); } catch (e) { /* closed */ } }); finish({ error: 'RESTART' }); };
    kkCancel = cancel;
    const handler = async (req, res) => {
      const u = new URL(req.url, 'http://localhost');
      if (u.pathname !== '/kakao') { res.writeHead(404); res.end(); return; }
      const done = (msg, r) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>거위 캘린더</title><body style="font-family:sans-serif;text-align:center;padding-top:80px"><h2>' + msg + '</h2><p>이 창은 닫아도 돼.</p></body>'); finish(r); };
      if (u.searchParams.get('state') !== state) return done('연결 실패', { error: 'STATE' });
      if (u.searchParams.get('error') || !u.searchParams.get('code')) return done('연결을 취소했어', { error: 'DENIED' });
      try {
        const j = await kkToken({ grant_type: 'authorization_code', code: u.searchParams.get('code'), redirect_uri: K_REDIR });
        if (!j.refresh_token) return done('연결 실패', { error: 'NOREFRESH' });
        if (j.scope && !/(^|\s)talk_calendar(\s|$)/.test(String(j.scope))) return done('톡캘린더 동의가 빠졌어. 다시 연결해줘', { error: 'SCOPE' });
        kk.refresh = j.refresh_token; kk.access = j.access_token; kk.exp = Date.now() + (Number(j.expires_in) || 3000) * 1000; kk.err = null; kk.events = [];
        kkSave(); await kkSync();
        if (kk.err === 'PERM') return done('이 카카오 계정은 아직 허용되지 않았어', { error: 'PERM' });
        done('카카오 연결 완료', { ok: true, saved: canEnc() });
      } catch (e) { done('연결 실패', { error: e.code || 'NET' }); }
    };
    let up = 0, bad = 0;
    const open = () => require('electron').shell.openExternal('https://kauth.kakao.com/oauth/authorize?' + new URLSearchParams({ client_id: K_CID, redirect_uri: K_REDIR, response_type: 'code', scope: 'talk_calendar', state }).toString());
    ['127.0.0.1', '::1'].forEach((h) => { const s = http.createServer(handler); srvs.push(s); s.on('error', () => { if (++bad === 2) finish({ error: 'PORT' }); else if (up + bad === 2 && up) open(); }); s.listen(K_PORT, h, () => { up++; if (up + bad === 2) open(); }); });
    to = setTimeout(() => finish({ error: 'TIMEOUT' }), 5 * 60 * 1000);
  });
  return kkFlow;
}
let gFlow = null, gCancel = null;
function gAdd(hint) {
  if (gFlow && gCancel) gCancel();
  const loginHint = /^[^\s@]{1,64}@[^\s@]{1,80}$/.test(String(hint || '')) ? String(hint) : '';
  const wantDrive = !g.accts.length || (!!loginHint && !!dMain() && dMain().email === loginHint.toLowerCase());
  gFlow = new Promise((resolve) => {
    const verifier = b64u(crypto.randomBytes(48)), challenge = b64u(crypto.createHash('sha256').update(verifier).digest()), state = b64u(crypto.randomBytes(16));
    let redir = '', fin = false, to = null;
    const finish = (r) => { if (fin) return; fin = true; clearTimeout(to); setTimeout(() => { try { srv.close(); } catch (e) { /* closed */ } }, 800); if (gCancel === cancel) { gFlow = null; gCancel = null; } resolve(r); gPush(); };
    const cancel = () => finish({ error: 'RESTART' });
    gCancel = cancel;
    const srv = http.createServer(async (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/') { res.writeHead(404); res.end(); return; }
      const done = (msg, r) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta charset="utf-8"><title>거위 캘린더</title><body style="font-family:sans-serif;text-align:center;padding-top:80px"><h2>' + msg + '</h2><p>이 창은 닫아도 돼.</p></body>'); finish(r); };
      if (u.searchParams.get('state') !== state) return done('연결 실패', { error: 'STATE' });
      if (u.searchParams.get('error') || !u.searchParams.get('code')) return done('연결을 취소했어', { error: 'DENIED' });
      try {
        const j = await gToken({ grant_type: 'authorization_code', code: u.searchParams.get('code'), code_verifier: verifier, redirect_uri: redir });
        if (!j.refresh_token) return done('연결 실패', { error: 'NOREFRESH' });
        if (!/calendar\.events/.test(String(j.scope || ''))) return done('캘린더 권한을 체크하지 않았어. 다시 연결해줘', { error: 'SCOPE' });
        const info = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer ' + j.access_token } }).then((r) => r.json()).catch(() => ({}));
        const email = String(info.email || '').toLowerCase(); if (!email) return done('연결 실패', { error: 'NOEMAIL' });
        let a = g.accts.find((x) => x.email === email);
        if (!a) { a = { email, cals: [], events: [] }; g.accts.push(a); }
        a.refresh = j.refresh_token; a.since = Date.now(); a.drive = /drive\.appdata/.test(String(j.scope || '')); a.access = j.access_token; a.exp = Date.now() + (Number(j.expires_in) || 3000) * 1000; a.err = null;
        gSave();
        try { await gSyncAcct(a); gSave(); } catch (e) { a.err = 'NET'; }
        done('구글 연결 완료', { ok: true, email, saved: canEnc(), main: dMain() === a, drive: a.drive }); if (dMain() === a) setTimeout(dSync, 300);
      } catch (e) { done('연결 실패', { error: e.code || 'NET' }); }
    });
    to = setTimeout(() => finish({ error: 'TIMEOUT' }), 5 * 60 * 1000);
    srv.on('error', () => finish({ error: 'PORT' }));
    srv.listen(0, '127.0.0.1', () => {
      redir = 'http://127.0.0.1:' + srv.address().port;
      require('electron').shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(Object.assign({ client_id: G_CID, redirect_uri: redir, response_type: 'code', scope: G_SCOPE + (wantDrive ? ' ' + G_DRIVE : ''), code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: loginHint ? 'consent' : 'consent select_account', state }, loginHint ? { login_hint: loginHint } : {})).toString());
    });
  });
  return gFlow;
}

let updBusy = false;
async function checkUpdate() {
  if (updBusy) return; updBusy = true;
  try {
    const r = await fetch(FEED + 'latest.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('feed');
    const m = await r.json();
    const names = Object.keys(m.files || {});
    const ok = /^\d+\.\d+\.\d+$/.test(m.version) && CALW.cmp(m.version, CALW.ver) > 0 && names.includes('core.js')
      && names.every((n) => /^[\w.-]+$/.test(n)) && !(m.minBase && CALW.cmp(CALW.bv, m.minBase) < 0);
    if (ok) {
      const d = path.join(CALW.upRoot, m.version);
      fs.mkdirSync(d, { recursive: true });
      for (const n of names) {
        const rr = await fetch(FEED + m.version + '/' + n, { cache: 'no-store' });
        if (!rr.ok) throw new Error('file');
        const buf = Buffer.from(await rr.arrayBuffer());
        if (crypto.createHash('sha256').update(buf).digest('hex') !== m.files[n]) throw new Error('hash');
        fs.writeFileSync(path.join(d, n), buf);
      }
      const t = path.join(CALW.upRoot, 'current.json.tmp');
      fs.writeFileSync(t, JSON.stringify({ version: m.version }));
      fs.renameSync(t, path.join(CALW.upRoot, 'current.json'));
      if (tray) tray.setToolTip('거위 캘린더 · 새 버전 ' + m.version + ' 준비됨');
      const tryRestart = () => {
        if (process.env.CALW_NORELAUNCH) return;
        if (win && !win.isDestroyed() && win.isFocused()) { setTimeout(tryRestart, 15000); return; }
        app.isQuitting = true; app.relaunch(); app.quit();
      };
      setTimeout(tryRestart, 3000);
    }
  } catch (e) { /* offline or bad feed: keep current version */ }
  updBusy = false;
}

function alarmMoment(ev) {
  const [y, m, d] = ev.date.split('-').map(Number);
  const [hh, mm] = (cfg.alarmTime || '09:30').split(':').map(Number);
  return new Date(y, m - 1, d - (cfg.alarmDays ?? 1), hh, mm, 0).getTime();
}
function eventEnd(ev) {
  const [y, m, d] = ev.date.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).getTime();
}
function checkAlarms() {
  const now = Date.now();
  const due = events.filter((e) => !e.notified && now >= alarmMoment(e) && now <= eventEnd(e));
  const seen = new Set(cfg.wlSeen || []);
  const wdue = (wl.token ? wl.events : []).filter((e) => !e.hidden && !seen.has(e.id))
    .map((e) => ({ id: e.id, date: e.day, time: null, title: e.body })).filter((e) => now >= alarmMoment(e) && now <= eventEnd(e));
  const nseen = new Set(cfg.nvSeen || []);
  const ndue = (nv.user ? nv.events : []).filter((e) => !nseen.has(e.id) && now >= alarmMoment(e) && now <= eventEnd(e)).map((e) => ({ id: e.id, date: e.date, time: e.time, title: e.title }));
  if (ndue.length) { ndue.forEach((e) => nseen.add(e.id)); cfg.nvSeen = [...nseen].slice(-1500); save('config.json', cfg); wdue.push(...ndue); }
  const gseen = new Set(cfg.gSeen || []);
  const gdue = g.accts.flatMap((a) => (a.err === 'AUTH' ? [] : a.events)).filter((e) => !gseen.has(e.id) && now >= alarmMoment(e) && now <= eventEnd(e)).map((e) => ({ id: e.id, date: e.date, time: e.time, title: e.title }));
  if (gdue.length) { gdue.forEach((e) => gseen.add(e.id)); cfg.gSeen = [...gseen].slice(-3000); save('config.json', cfg); wdue.push(...gdue); }
  const kseen = new Set(cfg.kkSeen || []);
  const kdue = (kk.refresh ? kk.events : []).filter((e) => !kseen.has(e.id) && now >= alarmMoment(e) && now <= eventEnd(e)).map((e) => ({ id: e.id, date: e.date, time: e.time, title: e.title }));
  if (kdue.length) { kdue.forEach((e) => kseen.add(e.id)); cfg.kkSeen = [...kseen].slice(-1500); save('config.json', cfg); }
  if (!due.length && !wdue.length && !kdue.length) return;
  if (due.length) { due.forEach((e) => { e.notified = true; }); save('events.json', events); }
  if (wdue.length) { wdue.filter((e) => !nseen.has(e.id) && !gseen.has(e.id)).forEach((e) => seen.add(e.id)); cfg.wlSeen = [...seen].slice(-800); save('config.json', cfg); }
  showAlert([...due, ...wdue, ...kdue]);
}
function showAlert(list) {
  const wa = screen.getPrimaryDisplay().workArea;
  const h = Math.min(96 + list.length * 30, 320);
  if (alertWin && !alertWin.isDestroyed()) alertWin.destroy();
  alertWin = new BrowserWindow({
    width: 340, height: h, x: wa.x + wa.width - 356, y: wa.y + wa.height - h - 16,
    frame: false, transparent: true, resizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  alertWin.setAlwaysOnTop(true, 'screen-saver');
  alertWin.loadFile(path.join(__dirname, 'alert.html'), { query: { d: JSON.stringify(list.map((e) => ({ date: e.date, time: e.time, title: e.title }))), theme: cfg.theme } });
  alertWin.once('ready-to-show', () => alertWin.showInactive());
}

if (!app.requestSingleInstanceLock()) { app.quit(); } else {
  app.on('second-instance', () => { if (win) win.show(); });
  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('kr.goosedaddy.calwidget');
    cfg = Object.assign({}, DEF, load('config.json', {}));
    if (!cfg.m051) { cfg.m051 = true; cfg.autoTone = false; save('config.json', cfg); }
    events = load('events.json', []); tomb = load('tomb.json', {}) || {};
    wlLoad(); nvLoad(); gLoad(); kkLoad(); holLoad();
    setupPin();
    createWin();
    buildTray();
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.autostart });
    setTimeout(wlSync, 2500);
    setInterval(wlSync, 5 * 60 * 1000);
    setTimeout(gSync, 4500);
    setInterval(gSync, 5 * 60 * 1000);
    setTimeout(dSync, 6000);
    setInterval(dSync, 2 * 60 * 1000);
    setTimeout(nvSync, 3500);
    setTimeout(kkSync, 5500);
    setInterval(kkSync, 10 * 60 * 1000);
    setInterval(nvSync, 5 * 60 * 1000);
    setTimeout(checkUpdate, 8000);
    setInterval(checkUpdate, 3 * 60 * 1000);
    setInterval(checkAlarms, 30000);
    setInterval(deskTick, 350);
    setInterval(sampleTone, 20000);
    setTimeout(checkAlarms, 4000);
  });
  app.on('window-all-closed', (e) => e.preventDefault());
}

ipcMain.handle('init', () => ({ cfg, events, ver: CALW.ver, hol, wl: wlState(), nv: nvState(), g: gState(), kk: kkState() }));
ipcMain.handle('kkLogin', () => kkLogin());
ipcMain.handle('kkLogout', () => { kk.refresh = kk.access = null; kk.events = []; kk.err = null; kkSave(); kkPush(); return true; });
ipcMain.handle('kkAdd', async (_e, x) => {
  if (!kk.refresh) return { error: 'AUTH' };
  if (!x || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || (x.time && !/^\d{2}:\d{2}$/.test(x.time)) || !String(x.title || '').trim()) return { error: 'INVALID' };
  const [y, m, d] = x.date.split('-').map(Number);
  let time;
  if (x.time) { const [hh, mm] = x.time.split(':').map(Number); const st = new Date(y, m - 1, d, hh, mm - (mm % 5)); const iso = (t) => t.toISOString().slice(0, 19) + 'Z'; time = { start_at: iso(st), end_at: iso(new Date(st.getTime() + 3600000)), time_zone: 'Asia/Seoul', all_day: false }; }
  else { const nx = new Date(Date.UTC(y, m - 1, d + 1)); time = { start_at: x.date + 'T00:00:00Z', end_at: nx.toISOString().slice(0, 10) + 'T00:00:00Z', time_zone: 'Asia/Seoul', all_day: true }; }
  try { await kkApi('POST', K_API + 'create/event', { calendar_id: 'primary', event: JSON.stringify({ title: String(x.title).trim().slice(0, 50), time }) }); }
  catch (e) { if (e.code === 'AUTH') { kk.err = 'AUTH'; kkPush(); } return { error: e.code || 'NET' }; }
  await kkSync(); return { ok: true };
});
ipcMain.handle('kkDelete', async (_e, id) => {
  const ev = kk.events.find((e) => e.evId === id);
  if (!kk.refresh || !ev || !ev.write) return { error: 'INVALID' };
  try { await kkApi('DELETE', K_API + 'delete/event?event_id=' + encodeURIComponent(id)); } catch (e) { return { error: e.code || 'NET' }; }
  await kkSync(); return { ok: true };
});
ipcMain.handle('gAdd', (_e, hint) => gAdd(hint));
ipcMain.handle('gRemove', (_e, email) => { g.accts = g.accts.filter((a) => a.email !== email); ds.fileId = null; ds.err = null; gSave(); gPush(); return true; });
ipcMain.handle('gSetMain', async (_e, email) => { if (!g.accts.some((a) => a.email === email)) return false; g.main = email; ds.fileId = null; ds.err = null; ds.at = 0; gSave(); gPush(); await dSync(); return true; });
ipcMain.handle('dSync', async () => { await dSync(); return dState(); });
ipcMain.handle('gAddEvent', async (_e, x) => {
  const a = g.accts.find((y) => y.email === (x && x.acct));
  if (!a) return { error: 'AUTH' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date) || (x.time && !/^\d{2}:\d{2}$/.test(x.time)) || !String(x.title || '').trim() || String(x.title).length > 300) return { error: 'INVALID' };
  const [y, m, d] = x.date.split('-').map(Number);
  let body;
  if (x.time) {
    const [hh, mm] = x.time.split(':').map(Number); const st = new Date(y, m - 1, d, hh, mm, 0), en = new Date(st.getTime() + 3600000);
    body = { summary: String(x.title).trim(), start: { dateTime: st.toISOString() }, end: { dateTime: en.toISOString() } };
  } else { const n = new Date(y, m - 1, d + 1); body = { summary: String(x.title).trim(), start: { date: x.date }, end: { date: ymd(n) } }; }
  try { await gApi(a, 'POST', G_API + 'calendars/primary/events', body); } catch (e) { if (e.code === 'AUTH') a.err = 'AUTH'; return { error: e.code || 'NET' }; }
  await gSync(); return { ok: true };
});
ipcMain.handle('gDelete', async (_e, id) => {
  const ev = g.accts.flatMap((a) => a.events).find((e) => e.id === id);
  const a = ev && g.accts.find((y) => y.email === ev.acct);
  if (!ev || !a || !ev.write) return { error: 'INVALID' };
  try { await gApi(a, 'DELETE', G_API + 'calendars/' + encodeURIComponent(ev.calId) + '/events/' + encodeURIComponent(ev.evId)); } catch (e) { if (e.status !== 410 && e.status !== 404) return { error: e.code || 'NET' }; }
  await gSync(); return { ok: true };
});
ipcMain.handle('nvLogin', async (_e, a) => {
  const user = String((a && a.user) || '').trim().replace(/@naver\.com$/i, ''), pass = String((a && a.pass) || '').trim();
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(user) || pass.length < 1 || pass.length > 64) return { error: 'FORMAT' };
  try {
    const cals = await caldav.discover(NV_BASE, user, pass);
    nv.user = user; nv.pass = pass; nv.cals = cals; nv.events = []; nv.err = null;
    nvSave(); await nvSync();
    return nv.user ? { ok: true, saved: canEnc(), cals: cals.length } : { error: 'AUTH' };
  } catch (e) { return { error: e.code || 'NET' }; }
});
ipcMain.handle('nvLogout', () => { nv.user = nv.pass = null; nv.cals = []; nv.events = []; nv.err = null; nvSave(); nvPush(); return true; });
ipcMain.handle('nvAdd', async (_e, a) => {
  if (!nv.user || !nv.cals.length) return { error: 'AUTH' };
  if (!a || !/^\d{4}-\d{2}-\d{2}$/.test(a.date) || (a.time && !/^\d{2}:\d{2}$/.test(a.time)) || !String(a.title || '').trim() || String(a.title).length > 300) return { error: 'INVALID' };
  try { await caldav.createEvent(nv.cals[0], nv.user, nv.pass, { date: a.date, time: a.time || null, title: String(a.title).trim() }); }
  catch (e) { return { error: e.code || 'NET' }; }
  await nvSync(); return { ok: true };
});
ipcMain.handle('nvDelete', async (_e, href) => {
  if (!nv.user) return { error: 'AUTH' };
  const ev = nv.events.find((x) => x.href === href);
  if (!ev || ev.recurring) return { error: 'INVALID' };
  try { await caldav.deleteEvent(ev.href, nv.user, nv.pass); } catch (e) { return { error: e.code || 'NET' }; }
  await nvSync(); return { ok: true };
});
ipcMain.handle('openUrl', (_e, k) => { const U = { naverSec: 'https://nid.naver.com/user2/help/myInfoV2?m=viewSecurity' }; if (U[k]) require('electron').shell.openExternal(U[k]); });
ipcMain.handle('wlLogin', async (_e, pin) => {
  if (!/^\d{6}$/.test(String(pin || ''))) return { error: 'FORMAT' };
  try {
    const r = await rpc('api_widget_login', { p_pin: String(pin) });
    if (!r || r.error || !r.wtoken) return { error: (r && r.error) || 'FAIL', left: r && r.left };
    wl.token = r.wtoken; wl.me = { role: r.role, name: r.name, team: r.team, grp: r.grp, scope_all: r.scope_all }; wl.events = []; wl.err = null;
    wlSave(); await wlSync();
    return { ok: true, saved: canEnc() };
  } catch (e) { return { error: 'NET' }; }
});
ipcMain.handle('wlLogout', async () => {
  const t = wl.token; wl.token = null; wl.me = null; wl.events = []; wl.err = null; wlSave(); wlPush();
  if (t) { try { await rpc('api_widget_logout', { p_wtoken: t }); } catch (e) { /* offline: token expires on its own */ } }
  return true;
});
ipcMain.handle('wlSync', async () => { await wlSync(); return wlState(); });
ipcMain.handle('wlAdd', async (_e, a) => {
  if (!wl.token) return { error: 'AUTH' };
  const AUDS = ['me', 'all', 'lead', 'ceo', 'ceol', 'ldr', 'grp', 'grpl'];
  if (!a || !/^\d{4}-\d{2}-\d{2}$/.test(a.day) || !String(a.body || '').trim() || String(a.body).length > 500 || !AUDS.includes(a.aud)) return { error: 'INVALID' };
  try { await rpc('api_widget_event_add', { p_wtoken: wl.token, p_day: a.day, p_body: String(a.body).trim(), p_aud: a.aud }); }
  catch (e) { return { error: e.code || 'NET' }; }
  await wlSync(); return { ok: true };
});
ipcMain.handle('wlDelete', async (_e, id) => {
  if (!wl.token) return { error: 'AUTH' };
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { error: 'INVALID' };
  try { await rpc('api_widget_event_delete', { p_wtoken: wl.token, p_id: id }); } catch (e) { return { error: e.code || 'NET' }; }
  await wlSync(); return { ok: true };
});
ipcMain.handle('saveEvents', (_e, list) => {
  if (!Array.isArray(list)) return false;
  if (setEvents(list)) dSoon(); return true;
});
ipcMain.handle('setCfg', (_e, patch) => {
  if (patch.w !== undefined) patch.w = clampW(patch.w);
  if (patch.wallScale !== undefined) patch.wallScale = Math.max(40, Math.min(100, Math.round(Number(patch.wallScale) || 85)));
  if (patch.bgOpacity !== undefined) patch.bgOpacity = Math.max(0, Math.min(100, Math.round(Number(patch.bgOpacity) || 0)));
  const modeOrSize = patch.mode !== undefined || patch.w !== undefined || patch.lock !== undefined || patch.freeze !== undefined || patch.wallScale !== undefined;
  const alarmChanged = (patch.alarmTime && patch.alarmTime !== cfg.alarmTime) || (patch.alarmDays !== undefined && patch.alarmDays !== cfg.alarmDays);
  Object.assign(cfg, patch);
  save('config.json', cfg);
  if (patch.autostart !== undefined && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!cfg.autostart });
  if (alarmChanged) {
    const now = Date.now();
    events.forEach((e) => { if (alarmMoment(e) > now) e.notified = false; });
    save('events.json', events);
  }
  if (patch.bgOpacity !== undefined || patch.autoTone !== undefined) setTimeout(sampleTone, 100);
  if (modeOrSize) { applyMode(); if (tray && tray.refresh) tray.refresh(); } else win.webContents.send('cfg', cfg);
  return cfg;
});
ipcMain.handle('testAlarm', () => {
  const t = new Date();
  const p = (n) => String(n).padStart(2, '0');
  showAlert([{ date: `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate() + 1)}`, time: '15:00', title: '알림 미리보기' }]);
});
ipcMain.handle('closeAlert', () => { if (alertWin && !alertWin.isDestroyed()) alertWin.destroy(); });
ipcMain.handle('hide', () => win.hide());
ipcMain.on('frzHover', (_e, over) => { if (win && cfg.freeze) { try { win.setIgnoreMouseEvents(!over, { forward: true }); } catch (e) { /* ignore */ } } });
ipcMain.on('dragStart', (_e, kind, arg) => {
  if (!win || drag) return;
  const c = screen.getCursorScreenPoint(), b = win.getBounds();
  if (kind === 'grip') {
    if (cfg.mode === 'wall' || cfg.lock) return;
    drag = { kind, sx: c.x, sw: b.width, x: b.x, y: b.y, last: -1 };
  } else if (kind === 'wall') {
    if (cfg.mode !== 'wall') { cfg.wallScale = clampScale(arg && arg.val); save('config.json', cfg); win.webContents.send('cfg', cfg); return; }
    const track = Math.max(1, Number(arg && arg.track) || 100) * win.webContents.getZoomFactor();
    drag = { kind, sx: c.x, sv: clampScale(arg && arg.val), tw: Math.max(40, track), last: -1 };
  } else return;
  applying = true;
  drag.t = setInterval(dragTick, 16);
  drag.guard = setTimeout(endDrag, 60000);
  dragTick();
});
ipcMain.on('dragEnd', endDrag);
ipcMain.on('wallLive', (_e, v) => {
  if (!win || cfg.mode !== 'wall') return;
  cfg.wallScale = Math.max(40, Math.min(100, Math.round(Number(v) || 85)));
  applyMode();
});
ipcMain.handle('center', () => {
  if (!win) return;
  if (cfg.mode === 'wall') { cfg.wAuto = true; cfg.wcenter = true; }
  else {
    const b = win.getBounds(), wa = screen.getDisplayMatching(b).workArea;
    cfg.x = wa.x + Math.round((wa.width - b.width) / 2); cfg.y = wa.y + Math.round((wa.height - b.height) / 2);
  }
  save('config.json', cfg); applyMode();
});
ipcMain.handle('checkUpdate', async () => { await checkUpdate(); return CALW.ver; });
ipcMain.on('resizeTo', (_e, w) => {
  if (!win || cfg.mode === 'wall' || cfg.lock) return;
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  const nw = Math.min(clampW(w), Math.floor((wa.height - 16) * BW / BH)), b = win.getBounds();
  win.setBounds({ x: b.x, y: b.y, width: nw, height: Math.round(nw * BH / BW) });
  win.webContents.setZoomFactor(nw / BW);
});
