const picks = {}, st = {};
const frame = (sec, o) => sec.render(o, st[sec.id]);
function paint(sec, minis) {
  const s = st[sec.id], el = $('#' + sec.id), o = sec.opts[s.o];
  if (minis) $('.minis', el).innerHTML = sec.opts.map((x, i) => `<div class="mi" ${i === s.o ? 'data-on' : ''} ${picks[sec.id] === i ? 'data-picked' : ''}><div class="mini" inert>${sec.render(i, { ...s, o: i, view: sec.mini ?? s.view, mini: true })}</div><button data-opt="${i}" aria-pressed="${i === s.o}"><i>${L[i]}</i><span>${x[0]}</span></button></div>`).join('');
  $('.say', el).innerHTML = `<p><b>${L[s.o]}. ${o[0]}.</b> ${o[1]}${o[2] ? `<small>My pick: ${o[2]}</small>` : ''}</p><button class="choose" data-choose aria-pressed="${picks[sec.id] === s.o}">${picks[sec.id] === s.o ? 'Picked' : `Pick ${L[s.o]}`}</button>`;
  if (sec.views) $('.views', el).innerHTML = sec.views.map(([v, t]) => `<button data-view="${v}" aria-pressed="${s.view === v}">${t}</button>`).join('');
  $('.stage', el).innerHTML = frame(sec, s.o); sec.after?.($('.stage', el), s); fit();
}
function fit() { document.querySelectorAll('.stage,.mini').forEach(b => { const k = b.clientWidth / 1100, w = b.querySelector('.win'); if (w && k) { w.style.transform = `scale(${Math.min(1, k)})`; if (b.className === 'stage') b.style.height = 688 * Math.min(1, k) + 'px'; } }); }
function tray() {
  const got = S.filter(s => picks[s.id] !== undefined), line = got.map(s => `${s.short} ${L[picks[s.id]]}`).join(', ');
  $('.tray').innerHTML = `<p>${line || '<span>Pick one per item, then copy your picks and paste them to me.</span>'}</p><button ${got.length ? '' : 'disabled'} data-copy>Copy ${got.length} of ${S.length}</button>`;
  $('.pg-nav').innerHTML = S.map(s => `<a href="#${s.id}">${s.short}${picks[s.id] !== undefined ? `<b>${L[picks[s.id]]}</b>` : ''}</a>`).join('');
  return line;
}
$('#page').innerHTML = `<div class="pg"><header><h1>Pick a look for each</h1><p>Eight items, five options each. Click a small picture to try it in the big window. The mock-ups work: hover, click and type in them.</p></header><nav class="pg-nav" aria-label="Items"></nav>${S.map(s => `<section class="sec" id="${s.id}"><h2>${s.title}</h2><p>${s.ask}</p><div class="minis"></div><div class="say"></div>${s.views ? '<div class="views"></div>' : ''}<div class="stage"></div></section>`).join('')}</div><div class="tray"></div>`;
S.forEach(s => { st[s.id] = { o: 0, view: s.views?.[0][0], ...s.start }; paint(s, true); }); tray();
new ResizeObserver(fit).observe(document.body);
document.addEventListener('click', e => {
  if (e.target.closest('[data-copy]')) { const line = tray(); navigator.clipboard?.writeText(line); $('[data-copy]').textContent = 'Copied'; return; }
  const el = e.target.closest('.sec'); if (!el) return;
  const sec = S.find(s => s.id === el.id), s = st[sec.id], hit = q => e.target.closest(q);
  if (hit('[data-opt]')) { s.o = +hit('[data-opt]').dataset.opt; Object.assign(s, sec.reset?.()); paint(sec, true); $(`[data-opt="${s.o}"]`, el).focus({ preventScroll: true }); }
  else if (hit('[data-choose]')) { if (picks[sec.id] === s.o) delete picks[sec.id]; else picks[sec.id] = s.o; paint(sec, true); tray(); }
  else if (hit('[data-view]')) { s.view = hit('[data-view]').dataset.view; paint(sec); }
  else if (hit('.stage')) { const b = hit('[data-act]'); if (sec.on?.(b?.dataset.act, b?.dataset.v, s, el, b) !== false && (b || sec.away)) paint(sec); }
});
document.addEventListener('keydown', e => { const el = e.target.closest?.('.sec'); if (el && /^[1-5]$/.test(e.key) && !e.target.matches('input,textarea') && !e.metaKey) $(`[data-opt="${e.key - 1}"]`, el).click(); });
