const S = [], $ = (q, el = document) => el.querySelector(q), L = 'ABCDE';
const ic = (body, size = 20, cls = '') => `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke-width="1.8" aria-hidden="true">${body}</svg>`;
const I = (name, size, cls) => ic(ICONS[name], size, cls);
const dr = (d, size = 19, stroke = 3) => `<svg class="tl-drawing" viewBox="0 0 32 36" width="${size}" height="${size * 36 / 32}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path pathLength="1" d="${PATHS[d][1]}"/></svg>`;
const ib = (icon, label, act = '', extra = '') => `<button class="ib" aria-label="${label}" title="${label}" ${act ? `data-act="${act}"` : ''} ${extra}>${I(icon)}</button>`;
const lights = '<span class="lights" aria-hidden="true"><i></i><i></i><i></i></span>';
const sys = body => `<div class="win"><div class="sysbar">${lights}Tangent</div>${body}</div>`;
const COURSES = [['ocean', 'Oceanography', 'globe', '3 files, 9 videos'], ['stat', 'STAT 350', 'bars', '2 files, 14 videos'], ['logic', 'Critical Thinking', 'mind', '1 file, 5 videos'], ['bio', 'BIO 230', 'cell', '4 files, 2 videos']];

// Chalk pictures, in the 1600 by 900 frame of the films.
const T = (x, y, s, size = 46, fill = '#f3f2ee') => `<text x="${x}" y="${y}" text-anchor="middle" font-family="ui-rounded,'SF Pro Rounded',system-ui" font-weight="700" font-size="${size}" fill="${fill}">${s}</text>`;
const earth = (x, y, r = 90) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#5b8fc7"/><path d="M${x - r * .5} ${y - r * .5}q${r * .5}-${r * .3} ${r * .7} ${r * .1}t-${r * .3} ${r * .5}t-${r * .5}-${r * .1}zM${x + r * .1} ${y + r * .3}q${r * .4}-${r * .2} ${r * .5} ${r * .1}t-${r * .4} ${r * .3}z" fill="#7fb77e"/>`;
const moon = (x, y, r = 44) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#c9c9c7"/><circle cx="${x - r * .3}" cy="${y - r * .2}" r="${r * .22}" fill="#8b8a86"/><circle cx="${x + r * .3}" cy="${y + r * .3}" r="${r * .16}" fill="#8b8a86"/>`;
const sun = (x, y, r = 130) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f0a04b"/>${[...Array(12)].map((_, i) => { const a = i * Math.PI / 6; return `<path d="M${x + Math.cos(a) * r * 1.2} ${y + Math.sin(a) * r * 1.2}L${x + Math.cos(a) * r * 1.45} ${y + Math.sin(a) * r * 1.45}" stroke="#f0a04b" stroke-width="12" stroke-linecap="round"/>`; }).join('')}`;
const bulge = (x, y, rx, ry) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#5b8fc733" stroke="#9cc3ea" stroke-width="9"/>`;
const PICS = [
  bulge(700, 440, 270, 165) + earth(700, 440, 120) + moon(1240, 440, 60) + T(700, 690, 'Earth') + T(1240, 580, 'Moon') + T(980, 200, 'Two bulges', 60),
  sun(330, 440, 150) + earth(1080, 440, 100) + '<path d="M930 440H590M650 400l-60 40 60 40" stroke="#f3f2ee" stroke-width="12" fill="none" stroke-linecap="round"/>' + T(330, 760, 'Sun') + T(1080, 620, 'Earth') + T(760, 370, 'pull'),
  sun(270, 430, 130) + bulge(930, 430, 250, 125) + earth(930, 430, 95) + moon(1360, 430, 55) + '<path d="M520 640H1410" stroke="#8b8a86" stroke-width="7" stroke-dasharray="26 22"/>' + T(960, 725, 'Spring tide', 60, '#ff9a66') + T(1360, 550, 'Moon') + T(270, 720, 'Sun'),
  sun(270, 470, 130) + bulge(930, 510, 175, 140) + earth(930, 510, 95) + moon(930, 190, 55) + T(930, 770, 'Neap tide', 60, '#ff9a66') + T(1070, 205, 'Moon'),
  '<path d="M280 640H1340M280 640V210" stroke="#cfcec9" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M290 470C400 210 480 210 590 470S780 730 890 470 1080 210 1190 470s110 130 140 120" stroke="#9cc3ea" stroke-width="13" fill="none" stroke-linecap="round"/>' + T(440, 220, 'high') + T(745, 740, 'low') + T(1310, 720, 'hours'),
  '<path d="M180 330C480 230 640 450 900 350S1300 260 1440 330M180 590C480 490 640 710 900 610S1300 520 1440 590" stroke="#9cc3ea" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M1190 440H640M700 395l-62 45 62 45" stroke="#f3f2ee" stroke-width="12" fill="none" stroke-linecap="round"/>' + T(1300, 760, 'sea') + T(330, 760, 'river') + T(930, 200, 'The tide runs upstream', 56, '#ff9a66'),
];
const pic = (i, chalk = false) => `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="1600" height="900" fill="#0f1011"/><g ${chalk ? 'filter="url(#chalk)"' : ''}>${PICS[i % PICS.length]}</g></svg>`;
const thumb = (i, extra = '') => `<span class="tl-thumb o-th">${pic(i)}${extra}</span>`;
const PARTS = [['Why the sea has two bulges', '0:00', '0:48'], ['The Sun pulls too', '0:48', '0:53'], ['When the Moon and Sun line up', '1:41', '0:55'], ['When they pull at right angles', '2:36', '0:51'], ['Reading a tide table', '3:27', '']];

const side = (active = 'home', { courses = COURSES, brand = true, foot = '', list } = {}) => `<nav class="tl-sidebar" aria-label="Library">${brand ? `<div class="tl-side-brand"><img src="${LOGO}" alt="">tangent</div>` : ''}
<button class="tl-side-item" data-act="go" data-v="home" ${active === 'home' ? 'aria-current="page"' : ''}>${I('Home01Icon', 19)}<span class="tl-side-name">Home</span></button>
${list ?? `<div class="tl-side-label"><h2>Courses</h2><button class="tl-side-add" aria-label="New course">${I('Add01Icon', 18)}</button></div>${courses.map(c => sideCourse(c, active)).join('')}`}
<div class="tl-side-foot">${foot}<button class="tl-side-item" data-act="go" data-v="settings" ${active === 'settings' ? 'aria-current="page"' : ''}>${I('PreferenceHorizontalIcon', 19)}<span class="tl-side-name">Settings</span></button></div></nav>`;
const sideCourse = ([id, name, d], active, end = '') => `<button class="tl-side-item" data-act="go" data-v="${id}" ${active === id ? 'aria-current="page"' : ''}>${dr(d)}<span class="tl-side-name">${name}</span>${end}</button>`;
const app = (sidebar, page) => `<div class="tl-app">${sidebar}<main class="tl-main"><div class="tl-page">${page}</div></main></div>`;
const card = (i, title, meta, bar) => `<article class="tl-card">${thumb(i, bar ? `<progress class="tl-bar" value="${bar}" max="1"></progress>` : '')}<div class="tl-card-text"><button class="tl-cover">${title}</button><p class="tl-card-meta"><span>${meta}</span><span>${meta === 'No video yet' ? '' : '4 min'}</span></p></div></article>`;

const barEnd = (extra = '') => `<button class="ib t">1×</button>${extra}${ib('ClosedCaptionIcon', 'Captions', '', 'aria-pressed="true"')}${ib('FullScreenIcon', 'Fullscreen')}`;
const player = ({ n = 2, top, bottom, end = barEnd(), over = '', panel = '', cap = 'In either lineup, the effects add up.', video, title = '1.3 Spring and neap tides', capStyle = '' } = {}) => `<div class="pl"><div class="pl-col"><div class="pl-vid">${video ?? pic(n, true)}</div>
${cap ? `<div class="cap" data-up style="${capStyle}">${cap}</div>` : ''}${top ?? `<header class="pl-top">${ib('ArrowLeft02Icon', 'Back')}<div><p>Oceanography</p><h1>${title}</h1></div>${ib('CheckListIcon', 'Quiz')}${ib('BubbleChatIcon', 'Chat')}${ib('BookOpen01Icon', 'Textbook')}${ib('PlayListIcon', 'Sections')}</header>`}
${bottom ?? `<div class="pl-bot"><div class="seek"><i></i><b></b></div><div class="pl-row">${ib('PauseIcon', 'Pause')}${ib('GoBackward10SecIcon', 'Back 10 seconds')}${ib('GoForward10SecIcon', 'Forward 10 seconds')}<time>1:52 <span>/ 4:12</span></time><div class="end">${end}</div></div></div>`}${over}</div>${panel}</div>`;
const panel = (tab, body, foot = '') => `<aside class="side"><div class="side-top"><div class="tl-tabs">${['Quiz', 'Chat', 'Textbook', 'Sections'].map(t => `<button aria-pressed="${t === tab}">${t}</button>`).join('')}</div>${ib('Cancel01Icon', 'Close')}</div><div class="side-body">${body}</div>${foot}</aside>`;
const step = (what, value, lo, hi) => `<span class="step" role="group" aria-label="${what}"><button data-act="${what}" data-v="-1" aria-label="Smaller" ${lo ? 'disabled' : ''}>−</button><output>${value}</output><button data-act="${what}" data-v="1" aria-label="Bigger" ${hi ? 'disabled' : ''}>+</button></span>`;
