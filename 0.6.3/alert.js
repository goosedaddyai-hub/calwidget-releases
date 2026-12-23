const q = new URLSearchParams(location.search);
let list = [];
try { list = JSON.parse(q.get('d') || '[]'); } catch (e) { list = []; }
if (q.get('theme') === 'light') document.body.classList.add('light');
const wk = ['일', '월', '화', '수', '목', '금', '토'];
const today = new Date(); today.setHours(0, 0, 0, 0);
function label(ds) {
  const [y, m, d] = ds.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const diff = Math.round((dt - today) / 86400000);
  const rel = diff === 0 ? '오늘' : diff === 1 ? '내일' : diff + '일 뒤';
  return `${rel} ${m}/${d}(${wk[dt.getDay()]})`;
}
document.getElementById('t').textContent = `일정 알림 ${list.length}건`;
const l = document.getElementById('l');
list.forEach((e) => {
  const r = document.createElement('div'); r.className = 'r';
  const b = document.createElement('b'); b.textContent = label(e.date) + (e.time ? ' ' + e.time : '');
  r.appendChild(b); r.appendChild(document.createTextNode(e.title));
  l.appendChild(r);
});
document.getElementById('x').onclick = () => window.api.closeAlert();
