/** Lays the pre-drawn chalk tiles along the trail. Measures once per width, fold or new video; nothing moves after that.
 *  Rows always read left to right; the line comes back under them, through the next open chapter's heading. */
export function layTrail(trail: HTMLElement) {
  trail.querySelectorAll('.tl-ln').forEach(e => e.remove());
  const width = trail.clientWidth;
  if (!width) return;
  const pad = parseFloat(getComputedStyle(trail).paddingLeft) || 0, inner = width - pad * 2, gap = pad < 40 ? 24 : 30;
  const cols = Math.min(6, Math.max(2, Math.floor((inner + gap) / (176 + gap)))), tile = (inner - gap * (cols - 1)) / cols;
  trail.style.setProperty('--cols', `${cols}`); trail.style.setProperty('--tile', `${tile}px`);
  // The stickman stands on a card, so the first row needs headroom for him.
  trail.querySelectorAll<HTMLElement>('.tl-stops').forEach(ul => { ul.toggleAttribute('data-guy', [...ul.children].slice(0, cols).some(li => li.hasAttribute('data-here') && !li.querySelector('.tl-stop'))); });
  const L = 14, R = width - 14, r = 20, out = document.createDocumentFragment(), origin = trail.getBoundingClientRect().top;
  const top = (e: Element) => e.getBoundingClientRect().top - origin;
  let past = !!trail.querySelector('[data-here]');
  const put = (kind: string, x: number, y: number, w = 0, h = 0, transform = '') => {
    const e = document.createElement('i');
    e.className = `tl-ln tl-ln-${kind}`; if (!past) e.dataset.ahead = '';
    Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: w ? `${w}px` : '', height: h ? `${h}px` : '', transform });
    out.append(e);
  };
  const v = (x: number, a: number, b: number) => { if (b > a) put('v', x - 5, a, 0, b - a); };
  const h = (y: number, a: number, b: number) => { if (b > a) put('h', a, y - 5, b - a); };
  /** From the end of a row at the right edge, down, back to the left edge at `y`. */
  const back = (from: number, y: number) => {
    v(R, from + r, y - r); put('c', R - 20, y - 20, 0, 0, 'scaleX(-1)'); h(y, L + r, R - r); put('c', L - 5, y - 5, 0, 0, 'scaleY(-1)');
  };
  let y: number | null = null, right: number | null = null;
  const chapters = [...trail.querySelectorAll<HTMLElement>('.tl-chapter')];
  chapters.forEach((chapter, n) => {
    const head = chapter.querySelector<HTMLElement>('header')!, mid = top(head) + head.offsetHeight / 2;
    if (right !== null) { back(right, mid); y = mid + r; right = null; }
    else { if (y !== null) v(L, y, mid); h(mid, L, pad + 2); y = mid; }
    const rows: { t: number; items: HTMLElement[] }[] = [];
    for (const li of chapter.querySelectorAll<HTMLElement>('.tl-stops>li')) {
      const t = top(li), last = rows[rows.length - 1];
      if (last && Math.abs(last.t - t) < 4) last.items.push(li); else rows.push({ t, items: [li] });
    }
    rows.forEach((row, i) => {
      const m = row.t + tile * 9 / 32, here = row.items.find(li => li.hasAttribute('data-here')), end = i === rows.length - 1 && n === chapters.length - 1;
      v(L, y!, m - r); put('c', L - 5, m - 20);
      const stop = end ? row.items[row.items.length - 1].offsetLeft + pad + 40 : R - r;
      if (here) { const x = Math.min(stop, here.offsetLeft + pad + 60); h(m, L + r, x); past = false; h(m, x, stop); } else h(m, L + r, stop);
      if (end) return;
      put('c', R - 20, m - 5, 0, 0, 'rotate(180deg)');
      if (i < rows.length - 1) { const under = Math.max(...row.items.map(li => top(li) + li.offsetHeight)) + 23; back(m, under); y = under + r; } else right = m;
    });
  });
  trail.prepend(out);
}
