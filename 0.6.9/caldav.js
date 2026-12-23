const crypto = require('crypto');

const NS = '(?:[A-Za-z0-9_-]+:)?';
const unesc = (s) => String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#13;/g, '\r').replace(/&#10;/g, '\n').replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');
const re = (name, g) => new RegExp('<' + NS + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + NS + name + '>', g ? 'gi' : 'i');
const tag = (xml, name) => { const m = String(xml).match(re(name)); return m ? m[1] : null; };
const tags = (xml, name) => [...String(xml).matchAll(re(name, true))].map((m) => m[1]);
const pad = (n) => String(n).padStart(2, '0');
const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class DavError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

async function dav(method, url, auth, opt = {}) {
  const headers = { Authorization: auth, 'User-Agent': 'CalWidget/1.0', ...(opt.headers || {}) };
  if (opt.depth != null) headers.Depth = String(opt.depth);
  if (opt.body && !headers['Content-Type']) headers['Content-Type'] = 'application/xml; charset=utf-8';
  let r;
  try { r = await fetch(url, { method, headers, body: opt.body, redirect: 'follow' }); } catch (e) { throw new DavError('NET', 0); }
  const text = await r.text();
  if (r.status === 401 || r.status === 403) throw new DavError('AUTH', r.status);
  return { status: r.status, text, url: r.url || url };
}
const basic = (user, pass) => 'Basic ' + Buffer.from(user + ':' + pass, 'utf8').toString('base64');

async function discover(base, user, pass) {
  const auth = basic(user, pass);
  const root = base.replace(/\/+$/, '') + '/';
  const propfind = (props) => `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`;
  let principal = null;
  const tries = [root, root + '.well-known/caldav', root + 'principals/users/' + encodeURIComponent(user) + '/', root + 'principals/' + encodeURIComponent(user) + '/'];
  for (const u of tries) {
    const r = await dav('PROPFIND', u, auth, { depth: 0, body: propfind('<d:current-user-principal/>') });
    if (r.status >= 400) continue;
    const cup = tag(r.text, 'current-user-principal');
    const href = cup && tag(cup, 'href');
    if (href) { principal = new URL(unesc(href).trim(), r.url).href; break; }
  }
  if (!principal) principal = root + 'principals/users/' + encodeURIComponent(user) + '/';
  let home = null;
  {
    const r = await dav('PROPFIND', principal, auth, { depth: 0, body: propfind('<c:calendar-home-set/>') });
    const hs = r.status < 400 ? tag(r.text, 'calendar-home-set') : null;
    const href = hs && tag(hs, 'href');
    home = href ? new URL(unesc(href).trim(), r.url).href : null;
  }
  if (!home) home = root + 'caldav/' + encodeURIComponent(user) + '/calendar/';
  const r = await dav('PROPFIND', home, auth, { depth: 1, body: propfind('<d:resourcetype/><d:displayname/><c:supported-calendar-component-set/>') });
  if (r.status >= 400) throw new DavError('DISCOVER', r.status);
  const cals = [];
  for (const resp of tags(r.text, 'response')) {
    const rt = tag(resp, 'resourcetype') || '';
    if (!new RegExp('<' + NS + 'calendar[\\s/>]', 'i').test(rt)) continue;
    const comps = tag(resp, 'supported-calendar-component-set');
    if (comps && !/VEVENT/i.test(comps)) continue;
    const href = tag(resp, 'href'); if (!href) continue;
    const url = new URL(unesc(href).trim(), r.url).href;
    const name = unesc(tag(resp, 'displayname') || '').replace(/<[^>]*>/g, '').trim() || decodeURIComponent(url.replace(/\/$/, '').split('/').pop());
    cals.push({ url: url.endsWith('/') ? url : url + '/', name });
  }
  if (!cals.length) throw new DavError('NOCAL', 0);
  return cals;
}

function parseDt(val, params) {
  const v = String(val).trim();
  let m = v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m || (params || []).some((p) => /^VALUE=DATE$/i.test(p))) {
    m = v.match(/^(\d{4})(\d{2})(\d{2})/); if (!m) return null;
    return { d: new Date(+m[1], +m[2] - 1, +m[3]), allDay: true };
  }
  m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return null;
  const d = m[7] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))) : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  return { d, allDay: false };
}
const icsText = (s) => String(s).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

function parseIcs(text) {
  const lines = String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = []; let cur = null, nest = 0;
  for (const line of lines) {
    const up = line.toUpperCase();
    if (up === 'BEGIN:VEVENT') { cur = { ex: [] }; nest = 0; continue; }
    if (!cur) continue;
    if (up.startsWith('BEGIN:')) { nest++; continue; }
    if (up === 'END:VEVENT') { if (cur.start && !cur.cancelled) out.push(cur); cur = null; continue; }
    if (up.startsWith('END:')) { nest = Math.max(0, nest - 1); continue; }
    if (nest) continue;
    const i = line.indexOf(':'); if (i < 1) continue;
    const [name, ...params] = line.slice(0, i).split(';'); const val = line.slice(i + 1);
    switch (name.toUpperCase()) {
      case 'UID': cur.uid = val.trim(); break;
      case 'SUMMARY': cur.summary = icsText(val); break;
      case 'DTSTART': cur.start = parseDt(val, params); break;
      case 'RRULE': cur.rrule = val.trim(); break;
      case 'STATUS': if (/CANCELLED/i.test(val)) cur.cancelled = true; break;
      case 'EXDATE': val.split(',').forEach((x) => { const p = parseDt(x, params); if (p) cur.ex.push(dkey(p.d)); }); break;
      case 'RECURRENCE-ID': { const p = parseDt(val, params); if (p) cur.rid = dkey(p.d); break; }
      default: break;
    }
  }
  return out;
}

const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
function expand(ev, from, to) {
  const s = ev.start.d, res = [];
  const base = new Date(s.getFullYear(), s.getMonth(), s.getDate());
  const inR = (d) => d >= from && d <= to;
  if (!ev.rrule) { if (inR(base)) res.push(base); return res; }
  const r = {}; ev.rrule.split(';').forEach((kv) => { const [k, v] = kv.split('='); if (k) r[k.toUpperCase()] = v || ''; });
  const interval = Math.max(1, parseInt(r.INTERVAL || '1', 10) || 1);
  const count = r.COUNT ? parseInt(r.COUNT, 10) : Infinity;
  let until = null; if (r.UNTIL) { const p = parseDt(r.UNTIL, []); if (p) until = new Date(p.d.getFullYear(), p.d.getMonth(), p.d.getDate(), 23, 59, 59); }
  const end = until && until < to ? until : to;
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map((x) => { const m = x.match(/^([+-]?\d+)?(SU|MO|TU|WE|TH|FR|SA)$/i); return m ? { n: m[1] ? +m[1] : 0, w: DOW[m[2].toUpperCase()] } : null; }).filter(Boolean);
  const bymd = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number).filter((n) => n >= 1 && n <= 31);
  let n = 0, guard = 0;
  const push = (d) => { if (d < base) return true; if (d > end) return false; n++; if (n > count) return false; if (inR(d)) res.push(d); return true; };
  const freq = (r.FREQ || '').toUpperCase();
  if (freq === 'DAILY') {
    for (let d = new Date(base); guard++ < 4000; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + interval)) { if (!push(d)) break; }
  } else if (freq === 'WEEKLY') {
    const days = (byday.length ? byday.map((b) => b.w) : [base.getDay()]).sort((a, b) => a - b);
    const wk0 = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay());
    outer: for (let w = new Date(wk0); guard++ < 2000; w = new Date(w.getFullYear(), w.getMonth(), w.getDate() + 7 * interval)) {
      if (w > end) break;
      for (const dw of days) { if (!push(new Date(w.getFullYear(), w.getMonth(), w.getDate() + dw))) break outer; }
    }
  } else if (freq === 'MONTHLY') {
    outer2: for (let i = 0; guard++ < 1200; i += interval) {
      const y = base.getFullYear(), mo = base.getMonth() + i; const first = new Date(y, mo, 1);
      if (first > end) break;
      const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(); let ds = [];
      if (byday.length) {
        for (const b of byday) {
          const all = []; for (let d = 1; d <= last; d++) { if (new Date(first.getFullYear(), first.getMonth(), d).getDay() === b.w) all.push(d); }
          if (b.n > 0 && all[b.n - 1]) ds.push(all[b.n - 1]); else if (b.n < 0 && all[all.length + b.n]) ds.push(all[all.length + b.n]); else if (!b.n) ds.push(...all);
        }
      } else ds = bymd.length ? bymd.filter((d) => d <= last) : (base.getDate() <= last ? [base.getDate()] : []);
      for (const d of ds.sort((a, b) => a - b)) { if (!push(new Date(first.getFullYear(), first.getMonth(), d))) break outer2; }
    }
  } else if (freq === 'YEARLY') {
    for (let y = base.getFullYear(); guard++ < 300; y += interval) {
      const d = new Date(y, base.getMonth(), base.getDate());
      if (d.getMonth() !== base.getMonth()) { if (new Date(y, 0, 1) > end) break; continue; }
      if (!push(d)) break;
    }
  } else if (inR(base)) res.push(base);
  return res;
}

async function listEvents(cal, user, pass, from, to) {
  const auth = basic(user, pass);
  const z = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const body = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range start="${z(from)}" end="${z(to)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  const r = await dav('REPORT', cal.url, auth, { depth: 1, body });
  if (r.status >= 400) throw new DavError('REPORT', r.status);
  const out = [];
  for (const resp of tags(r.text, 'response')) {
    const data = tag(resp, 'calendar-data'); const href = tag(resp, 'href');
    if (!data || !href) continue;
    const url = new URL(unesc(href).trim(), r.url).href;
    const evs = parseIcs(unesc(data));
    const overridden = {};
    evs.forEach((e) => { if (e.rid && e.uid) (overridden[e.uid] = overridden[e.uid] || new Set()).add(e.rid); });
    for (const e of evs) {
      const skip = new Set(e.ex); if (!e.rid && e.uid && overridden[e.uid]) overridden[e.uid].forEach((k) => skip.add(k));
      const occ = e.rid ? (e.start.d >= from && e.start.d <= to ? [new Date(e.start.d.getFullYear(), e.start.d.getMonth(), e.start.d.getDate())] : []) : expand(e, from, to);
      for (const d of occ) {
        const k = dkey(d); if (skip.has(k)) continue;
        out.push({ id: url + '#' + k, href: url, date: k, time: e.start.allDay ? null : `${pad(e.start.d.getHours())}:${pad(e.start.d.getMinutes())}`, title: e.summary || '(제목 없음)', cal: cal.name, recurring: !!(e.rrule || e.rid || evs.length > 1) });
      }
    }
  }
  return out;
}

async function createEvent(cal, user, pass, ev) {
  const uid = crypto.randomUUID() + '@calwidget';
  const now = new Date(); const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const [y, m, d] = ev.date.split('-').map(Number);
  let dt;
  if (ev.time) {
    const [hh, mm] = ev.time.split(':').map(Number);
    const s = new Date(y, m - 1, d, hh, mm, 0), e = new Date(s.getTime() + 3600000);
    const z = (x) => `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}00Z`;
    dt = `DTSTART:${z(s)}\r\nDTEND:${z(e)}`;
  } else {
    const n = new Date(y, m - 1, d + 1);
    dt = `DTSTART;VALUE=DATE:${y}${pad(m)}${pad(d)}\r\nDTEND;VALUE=DATE:${n.getFullYear()}${pad(n.getMonth() + 1)}${pad(n.getDate())}`;
  }
  const sum = String(ev.title).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//CalWidget//KO\r\nBEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:${stamp}\r\n${dt}\r\nSUMMARY:${sum}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
  const r = await dav('PUT', cal.url + encodeURIComponent(uid) + '.ics', basic(user, pass), { body: ics, headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'If-None-Match': '*' } });
  if (r.status >= 300) throw new DavError('PUT', r.status);
  return uid;
}

async function deleteEvent(href, user, pass) {
  const r = await dav('DELETE', href, basic(user, pass));
  if (r.status >= 300 && r.status !== 404) throw new DavError('DELETE', r.status);
}

module.exports = { discover, listEvents, createEvent, deleteEvent, parseIcs, expand, DavError };
