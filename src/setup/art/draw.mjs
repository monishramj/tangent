// Bakes the setup's chalk drawings (../paths.ts) into webp files here, and writes the logo that draws itself
// (src/logo.svg, also inside index.html). Run after changing a path: node src/setup/art/draw.mjs   Needs cwebp and Playwright's headless shell.
import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawings } from '../paths.ts';

const here = import.meta.dirname, tmp = mkdtempSync(path.join(os.tmpdir(), 'setup-art'));
const shell = process.env.CHROME ?? globSync(os.homedir() + '/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell').at(-1);
// The chalk of the films (packages/motion): a wavering edge, dust, and gaps where the chalk skipped.
const chalk = (w, h, k) => `<filter id="c" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="4" result="a"/><feDisplacementMap in="SourceGraphic" in2="a" scale="${7 * k}" xChannelSelector="R" yChannelSelector="G" result="b"/><feTurbulence type="fractalNoise" baseFrequency=".15" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="b" in2="n" scale="${6 * k}" xChannelSelector="R" yChannelSelector="G" result="r"/><feGaussianBlur in="r" stdDeviation="${3 * k}" result="bl"/><feTurbulence type="fractalNoise" baseFrequency=".11 .26" numOctaves="3" seed="9" result="c"/><feComposite in="bl" in2="c" operator="arithmetic" k2="1" k3="${.7 * k}" k4="${-.72 * k}" result="m"/><feComponentTransfer in="m" result="d"><feFuncA type="linear" slope="3.4" intercept="0"/></feComponentTransfer><feComposite in="r" in2="d" operator="in"/></filter>`;

function bake(name) {
  const { size: [w, h], strokes } = drawings[name], file = path.join(tmp, name);
  const body = strokes.map(([d, c, k]) => `<path d="${d}" stroke="${c}" stroke-width="${k}"/>`).join('');
  writeFileSync(`${file}.html`, `<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" fill="none" stroke-linecap="round" stroke-linejoin="round"><defs>${chalk(w, h, .8)}</defs><g filter="url(#c)">${body}</g></svg>`);
  execFileSync(shell, ['--hide-scrollbars', '--default-background-color=00000000', `--force-device-scale-factor=2`, `--window-size=${w},${h}`, `--screenshot=${file}.png`, `file://${file}.html`], { stdio: 'ignore' });
  execFileSync('cwebp', ['-quiet', '-q', '72', '-alpha_q', '72', `${file}.png`, '-o', `${file}.webp`]);
  return readFileSync(`${file}.webp`);
}
for (const name of Object.keys(drawings)) writeFileSync(path.join(here, `${name}.webp`), bake(name));

// The logo: a hand sweeps the curve round, then the tangent and the small circle are cut out of it. Solid inside, only
// its edge is rough. It is plain SVG and CSS, so in index.html it is on its way before any script has loaded.
const loose = i => { const v = Math.sin(i * 127.1) * 43758.5; return v - Math.floor(v) - .5; };
const outline = [...Array.from({ length: 25 }, (_, i) => { const a = Math.PI * (1 + i / 48); return [270 + 240 * Math.cos(a), 270 + 240 * Math.sin(a)]; }), [270, 270]];
let n = 0;
const rough = outline.flatMap(([x, y], i) => {
  const [u, v] = outline[(i + 1) % outline.length], long = Math.hypot(u - x, v - y), parts = Math.round(long / 5);
  return Array.from({ length: parts }, (_, k) => { const t = k / parts, off = 3 * (loose(++n) * .7 + loose(Math.floor(n / 3)) * .6); return `${(x + (u - x) * t - (v - y) / long * off).toFixed(1)} ${(y + (v - y) * t + (u - x) / long * off).toFixed(1)}`; });
}).join('L');
const logo = `<svg xmlns="http://www.w3.org/2000/svg" class="logo-drawn" aria-hidden="true" width="132" height="132" viewBox="0 0 300 300"><style>
.logo-drawn{overflow:visible}.logo-drawn [pathLength]{fill:none;stroke-dasharray:1.02;stroke-dashoffset:1.02;animation:logo-line .48s calc(var(--wait,0s) + .28s) cubic-bezier(.45,0,.4,1) forwards}
.logo-drawn .cut{stroke:#000;animation-duration:.23s;animation-delay:calc(var(--wait,0s) + .74s);animation-timing-function:cubic-bezier(.5,0,.2,1)}.logo-drawn .cut+.cut{animation-delay:calc(var(--wait,0s) + .89s)}
.logo-drawn .hand{transform-origin:270px 270px;transform:scaleX(0);animation:logo-hand .2s calc(var(--wait,0s) + .06s) cubic-bezier(.2,.8,.2,1) forwards,logo-turn .48s calc(var(--wait,0s) + .28s) cubic-bezier(.45,0,.4,1) forwards}
@keyframes logo-line{to{stroke-dashoffset:0}}@keyframes logo-hand{to{transform:scaleX(1)}}@keyframes logo-turn{from{transform:rotate(0deg)}98%{opacity:1}to{transform:rotate(90deg);opacity:0}}
@media (prefers-reduced-motion:reduce){.logo-drawn *{animation:none!important;stroke-dashoffset:0!important}}
</style><mask id="logo-sweep" maskUnits="userSpaceOnUse" x="0" y="0" width="300" height="300"><path d="M140 270A130 130 0 0 1 270 140" pathLength="1" stroke="#fff" stroke-width="262"/></mask><path d="M${rough}Z" fill="#fefae0" mask="url(#logo-sweep)"/><path class="hand" d="M30 270H270" stroke="#fefae0" stroke-width="7" stroke-linecap="round"/><path class="cut" d="M96 281L281 96" pathLength="1" stroke-width="9.5"/><path class="cut" d="M156.5 276V270A113.5 113.5 0 0 1 270 156.5H276" pathLength="1" stroke-width="8.6"/></svg>`;
writeFileSync(path.join(here, '../../logo.svg'), logo + '\n');
const page = path.join(here, '../../../index.html');
writeFileSync(page, readFileSync(page, 'utf8').replace(/<!--logo-->[^]*<!--\/logo-->/, () => `<!--logo-->${logo}<!--/logo-->`));
