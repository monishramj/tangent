const eq = '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>';
S.push({ id: 'sections', short: 'Sections', title: 'Sections with numbers', ask: 'A number to the left of every picture. Each list shows a watched section, the one playing, ones to come, one still being made and one that failed. Click a section to move there.', start: { at: 2 },
  opts: [['Quiet number', 'Today’s list with a small grey number in its own column. The one playing turns orange.', 'closest to what you know, and the numbers line up.'],
    ['Playlist', 'Like a YouTube playlist: tight rows, and the number turns into moving bars on the one playing.'],
    ['Chalk line', 'Numbers in circles on the chalk line from the course map. Filled means watched.'],
    ['Big pictures', 'Large pictures with a large number beside each, for finding a part by how it looks.'],
    ['Opens up', 'Short rows, and the playing section opens into a larger picture with what is being said.']],
  render(o, s) {
    const row = (p, i) => { const on = i === s.at, seen = i < s.at, st = i === 4 ? 'Being made' : i === 3 ? '2:36' : p[1], bar = on ? '<progress class="tl-bar" value=".4" max="1"></progress>' : seen && o !== 2 ? '<progress class="tl-bar" value="1" max="1"></progress>' : '';
      const pict = i === 4 ? `<span class="tl-thumb o-th"><span class="eq still"><i></i><i></i><i></i></span></span>` : thumb(i, bar), a = `data-act="at" data-v="${i}" ${on ? 'aria-current="true"' : ''} ${i === 4 ? 'disabled' : ''}`, tx = `<span class="sx"><b>${p[0]}</b><small>${st}${seen ? ', watched' : ''}</small></span>`;
      return [`<button class="so" ${a}><i class="n">${i + 1}</i>${pict}${tx}</button>`, `<button class="so b" ${a}><i class="n">${on ? eq : i + 1}</i>${pict}${tx}</button>`,
        `<button class="so c ${seen ? 'seen' : ''}" ${a}><i class="n">${seen ? tick(15) : i + 1}</i>${pict}${tx}</button>`,
        `<button class="so d" ${a}><i class="n">${i + 1}</i><span>${pict}${tx}</span></button>`,
        on ? `<button class="so e on" ${a}><i class="n">${i + 1}</i><span>${pict}${tx}<q>In either lineup, the effects add up.</q></span></button>` : `<button class="so e" ${a}><i class="n">${i + 1}</i>${pict}${tx}</button>`][o]; };
    const failed = `<div class="so ${['', 'b', 'c', 'd', 'e'][o]}" style="cursor:default"><i class="n">6</i><span class="tl-thumb" style="${o === 3 ? 'aspect-ratio:16/5' : ''}">${I('Alert02Icon', 20)}</span><span class="sx"><b>Tides in rivers</b><small>Didn’t work. <button data-act="none" style="text-decoration:underline;color:var(--fg)">Try again</button></small></span></div>`;
    return sys(player({ n: s.at, cap: '', panel: panel('Sections', `<div class="slist ${o === 2 ? 'line' : ''}">${PARTS.map(row).join('')}${o === 3 ? '' : failed}</div>`) })); },
  on(a, v, s) { if (a !== 'at') return false; s.at = +v; } });
