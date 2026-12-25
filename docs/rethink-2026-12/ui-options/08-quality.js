const Q = ['Auto', '720p', '1080p', '1440p', '4K'], SP = ['0.75×', '1×', '1.25×', '1.5×', '2×'], QN = ['Fits your window', 'Lightest', '', '', 'Needs a fast computer'];
S.push({ id: 'quality', short: 'Quality', title: 'Quality menu', ask: 'Auto, 720p, 1080p, 1440p and 4K. Click the buttons at the bottom right. Speed and subtitle size are shown too, so the bar stays tidy.', start: { q: 0, sp: 1, c: 2, m: 'main' },
  opts: [['Its own button', 'The bar shows “Auto” or “1080p” next to the speed. One click opens a short list.'],
    ['One gear', 'A gear holds speed, quality and subtitles, each with its own list behind it, like YouTube. The bar gets shorter.'],
    ['Everything in one panel', 'A single button opens a panel where speed, quality and subtitle size are all visible at once. No second level.', 'two clicks at most, and one button replaces three.'],
    ['Slider', 'A slider from light to sharp, with a plain sentence about what each step costs.'],
    ['Opens in the bar', 'The bar itself unfolds into the choices, so nothing covers the picture.']],
  render(o, s) {
    const open = s.m && !(s.mini && s.o !== o && !s.m), full = ib('FullScreenIcon', 'Fullscreen'), cc = ib('ClosedCaptionIcon', 'Captions', '', 'aria-pressed="true"'), sp = `<button class="ib t">${SP[s.sp]}</button>`;
    const opt = (list, cur, act, notes = []) => list.map((q, i) => `<button role="menuitemradio" aria-checked="${i === cur}" data-act="${act}" data-v="${i}"><span>${q}${notes[i] ? `<small class="qn">${notes[i]}</small>` : ''}</span>${i === cur ? tick(16) : ''}</button>`).join('');
    const pop = (w, body, menu = true) => open ? `<div class="${menu ? 'ui-menu-content' : 'pop'} rise" style="${menu ? 'bottom:50px;top:auto;' : 'padding:14px 16px;bottom:50px;'}right:0;width:${w}px;max-width:none;color:var(--fg)">${body}</div>` : '', wrap = x => `<span style="position:relative">${x}</span>`;
    const seg = (list, cur, act) => `<div class="seg">${list.map((x, i) => `<button data-act="${act}" data-v="${i}" aria-pressed="${i === cur}">${x}</button>`).join('')}</div>`, btn = (label, body) => `<button class="ib t" data-act="open" aria-expanded="${!!open}" aria-label="Playback settings">${body}</button>`;
    const go = (t, v, m) => `<button data-act="m" data-v="${m}"><span>${t}</span><span style="opacity:.65">${v} ›</span></button>`, back = t => `<button data-act="m" data-v="main"><span>‹ ${t}</span></button><span class="ui-menu-rule"></span>`;
    const gear = btn('', I('Settings01Icon', 21));
    const cost = ['Picks the size that fits your window.', 'Easiest on the battery.', 'Sharp on a normal screen.', 'Sharp in full screen on a laptop.', 'Sharpest. Makes most laptops warm.'][s.q];
    const end = [sp + wrap(btn('', Q[s.q]) + pop(230, opt(Q, s.q, 'q', QN))) + cc + full,
      cc + wrap(gear + pop(260, s.m === 'q' ? back('Quality') + opt(Q, s.q, 'q', QN) : s.m === 'sp' ? back('Speed') + opt(SP, s.sp, 'sp') : s.m === 'c' ? back('Subtitle size') + opt(CAPN, s.c, 'c') : go('Speed', SP[s.sp], 'sp') + go('Quality', Q[s.q], 'q') + go('Subtitle size', CAPN[s.c], 'c'))) + full,
      cc + wrap(btn('', I('PreferenceHorizontalIcon', 21)) + pop(372, `<p class="lbl">Speed</p>${seg(SP, s.sp, 'sp')}<p class="lbl">Quality</p>${seg(Q, s.q, 'q')}<div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px"><span class="lbl" style="margin:0">Subtitles</span>${step('cc', CAPN[s.c], !s.c, s.c === 4)}</div>`, false)) + full,
      sp + wrap(btn('', Q[s.q]) + pop(320, `<div style="display:flex;justify-content:space-between"><strong class="round" style="font-size:16px">${Q[s.q]}</strong></div><p class="sub" style="margin:2px 0 10px">${cost}</p><div class="o-slide" style="gap:10px"><small>Light</small><span>${Q.map((x, k) => `<button data-act="q" data-v="${k}" aria-label="${x}" ${k === s.q ? 'aria-pressed="true"' : ''}></button>`).join('')}</span><small>Sharp</small></div>`, false)) + cc + full,
      open ? `<span class="unf rise">${seg(Q, s.q, 'q')}${ib('Cancel01Icon', 'Close', 'open')}</span>` + full : sp + btn('', Q[s.q]) + cc + full][o];
    return sys(player({ end, capStyle: `font-size:${CAP[s.c]}px` })); },
  reset: () => ({ m: 'main' }),
  on(a, v, s) { if (a === 'open') s.m = s.m ? '' : 'main'; if (a === 'm') s.m = v; if (a === 'q') { s.q = +v; if (s.o === 0 || s.o === 4) s.m = ''; } if (a === 'sp') s.sp = +v; if (a === 'c') s.c = +v; if (a === 'cc') s.c += +v; } });
