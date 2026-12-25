const ZOOM = [80, 90, 100, 110, 125, 150], CAP = [14, 17, 20, 25, 31], CAPN = ['Tiny', 'Small', 'Normal', 'Large', 'Huge'];
const zoomStep = s => step('zoom', ZOOM[s.z] + '%', !s.z, s.z === 5), capStep = s => step('cap', CAPN[s.c], !s.c, s.c === 4);
const srow = (t, d, c) => `<div class="tl-setting-row"><span>${t}${d ? `<small>${d}</small>` : ''}</span>${c}</div>`;
const slider = (what, i, list) => `<span class="o-slide"><small style="font-size:12px">A</small><span>${list.map((_, k) => `<button data-act="${what}To" data-v="${k}" aria-label="${what === 'zoom' ? _ + '%' : CAPN[k]}" ${k === i ? 'aria-pressed="true"' : ''}></button>`).join('')}</span><small style="font-size:21px">A</small></span>`;
const setPage = (s, body) => app(side('settings'), `<div class="tl-settings" style="zoom:${ZOOM[s.z] / 100}"><h1 style="margin-bottom:18px">Settings</h1>${body}<h2>Playback</h2><div class="tl-box">${srow('Voice', '', '<button class="tl-quiet">Caramel</button>')}${srow('Quiz during the video', '', '<input type="checkbox" class="tl-switch" checked aria-label="Quiz">')}</div></div>`);
const preview = s => `<div class="o-prev"><div><span style="font-size:${7 * ZOOM[s.z] / 100}px"><b></b><b></b><b></b></span><p style="font-size:${13 * ZOOM[s.z] / 100}px"><strong>Oceanography</strong><br>9 of 14 sections made</p></div><div>${pic(2)}<em style="font-size:${CAP[s.c] * .56}px">The effects add up.</em></div></div>`;
S.push({ id: 'size', short: 'Size', title: 'Zoom and subtitle size', ask: 'The − and + buttons for the size of the whole app and of the subtitles. Cmd + and Cmd − will work in all five.', views: [['set', 'Settings'], ['play', 'Player']], start: { z: 2, c: 2, open: true },
  opts: [['Plain rows', 'Two rows in Settings. In the player, a small menu on the captions button.'],
    ['With a preview', 'Settings shows a small live picture of the app and of a subtitle, so you see the size before you leave the page.'],
    ['Small A to big A', 'A slider with stops, like text size on a phone. One tap jumps straight to a size.'],
    ['Right where it is', 'Point at the subtitle itself and − + appear on it. The app’s zoom sits at the bottom of the sidebar.'],
    ['One Aa button', 'One button opens a panel with both sizes. It is in the player and in the sidebar, so no trip to Settings.', 'both sizes in one place, always one click away.']],
  render(o, s) {
    const c = `font-size:${CAP[s.c]}px`, end = x => `<span style="position:relative">${x}</span>`;
    if (s.view === 'play') {
      const cc = `<button class="ib" aria-label="Captions" data-act="open" aria-expanded="${s.open}">${I('ClosedCaptionIcon')}</button>`, full = ib('FullScreenIcon', 'Fullscreen'), sp = '<button class="ib t">1×</button>';
      const menu = (w, body) => s.open ? `<div class="pop rise" style="right:0;bottom:50px;width:${w}px;padding:14px 16px;color:var(--fg)">${body}</div>` : '';
      const line = (t, x) => `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:42px"><span>${t}</span>${x}</div>`, sw = '<input type="checkbox" class="tl-switch" checked aria-label="Subtitles">';
      const ends = [sp + end(cc + menu(270, line('Subtitles', sw) + line('Size', capStep(s)))) + full,
        sp + end(cc + menu(320, `<div class="o-prev one"><div>${pic(2)}<em style="font-size:${CAP[s.c] * .62}px">The effects add up.</em></div></div>` + line('Size', capStep(s)))) + full,
        sp + end(cc + menu(300, line('Subtitles', sw) + slider('cap', s.c, CAP))) + full, sp + ib('ClosedCaptionIcon', 'Captions', '', 'aria-pressed="true"') + full,
        sp + end(`<button class="ib" aria-label="Sizes" data-act="open" aria-expanded="${s.open}"><b class="round" style="font-size:17px">Aa</b></button>` + menu(300, line('Subtitles', capStep(s)) + line('Whole app', zoomStep(s)) + '<button class="btn t" data-act="reset" style="margin:4px 0 -6px -12px;min-height:34px;font-size:14px">Back to normal</button>')) + ib('ClosedCaptionIcon', 'Captions', '', 'aria-pressed="true"') + full];
      return sys(player({ capStyle: c, end: ends[o], cap: o === 3 ? `In either lineup, the effects add up.<span class="o-on ${s.mini ? 'show' : ''}">${capStep(s)}</span>` : undefined }));
    }
    const box = rows => `<h2>Size</h2><div class="tl-box">${rows}</div>`;
    const cap = srow('Subtitles', '', capStep(s)), zoom = srow('Whole app', 'Or press Cmd + and Cmd −', zoomStep(s));
    if (o === 3 || o === 4) {
      const foot = o === 3 ? `<div class="o-foot">${zoomStep(s)}</div>` : `<div style="position:relative">${s.open ? `<div class="pop rise" style="left:0;bottom:46px;width:300px;padding:14px 16px">${srow('Whole app', '', zoomStep(s)).replace('tl-setting-row', 'tl-setting-row o-bare')}${srow('Subtitles', '', capStep(s)).replace('tl-setting-row', 'tl-setting-row o-bare')}</div>` : ''}<button class="tl-side-item" data-act="open"><b style="width:19px;font-size:15px">Aa</b><span class="tl-side-name">Size</span></button></div>`;
      return sys(app(side('home', { foot }), `<div style="zoom:${ZOOM[s.z] / 100}">${homeBody()}</div>`)).replace('tl-sidebar"', 'tl-sidebar o-show"');
    }
    return sys(setPage(s, [box(zoom + cap), `<h2>Size</h2><div class="tl-box" style="padding-top:18px">${preview(s)}${zoom + cap}</div>`, box(srow('Whole app', ZOOM[s.z] + '%', slider('zoom', s.z, ZOOM)) + srow('Subtitles', CAPN[s.c], slider('cap', s.c, CAP)))][o]));
  },
  on(a, v, s) { if (a === 'zoom') s.z += +v; if (a === 'cap') s.c += +v; if (a === 'zoomTo') s.z = +v; if (a === 'capTo') s.c = +v; if (a === 'open') s.open = !s.open; if (a === 'reset') s.z = s.c = 2; } });
const homeBody = () => `<header class="tl-head"><div><h1>Home</h1></div><button class="tl-quiet">${I('Add01Icon', 17)}Add a textbook</button></header><section class="tl-section" style="margin-top:6px"><h2>Recent courses</h2><ul class="tl-folders">${COURSES.slice(0, 3).map(c => `<li><button class="tl-folder">${dr(c[2], 30, 2.5)}<span class="tl-row-text"><strong>${c[1]}</strong><small>${c[3]}</small></span></button></li>`).join('')}</ul></section><section class="tl-section"><h2>Your videos</h2><ul class="tl-videos" style="grid-template-columns:repeat(3,1fr)">${[[2, 'Spring and neap tides'], [0, 'Why the sea has two bulges'], [4, 'Reading a tide table']].map(([i, t]) => `<li>${card(i, t, 'Oceanography', i === 2 && .42)}</li>`).join('')}</ul></section>`;
