// Draws book.png and frame.png with the films' chalk (packages/motion/src/film/bake.ts).
// node src/home/chalk/draw.mjs <a Chromium headless shell>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = import.meta.dirname, tmp = mkdtempSync(path.join(tmpdir(), 'chalk-'));
const filter = (w, h, k) => `<filter id="c" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="4" result="a"/><feDisplacementMap in="SourceGraphic" in2="a" scale="${7 * k}" xChannelSelector="R" yChannelSelector="G" result="b"/>
<feTurbulence type="fractalNoise" baseFrequency=".15" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="b" in2="n" scale="${6 * k}" xChannelSelector="R" yChannelSelector="G" result="r"/>
<feGaussianBlur in="r" stdDeviation="${3 * k}" result="bl"/><feTurbulence type="fractalNoise" baseFrequency=".11 .26" numOctaves="3" seed="9" result="c"/>
<feComposite in="bl" in2="c" operator="arithmetic" k2="1" k3="${.7 * k}" k4="${-.72 * k}" result="m"/><feComponentTransfer in="m" result="d"><feFuncA type="linear" slope="3.4" intercept="0"/></feComponentTransfer><feComposite in="r" in2="d" operator="in"/></filter>`;
function bake(name, w, h, scale, body, strength) {
  const page = path.join(tmp, `${name}.html`);
  writeFileSync(page, `<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round"><defs>${filter(w, h, strength)}</defs><g filter="url(#c)">${body}</g></svg>`);
  execFileSync(process.argv[2], ['--hide-scrollbars', '--default-background-color=00000000', `--force-device-scale-factor=${scale}`, `--window-size=${w},${h}`, `--screenshot=${path.join(here, name)}.png`, `file://${page}`], { stdio: 'ignore' });
}

// An open textbook; its graph grows off the page (the page's top edge stops for it), with one tangent line.
const white = '#f3f2ee', grey = '#a3a29d', orange = '#ff7a3d';
const text = [[0, 104], [1, 92], [2, 110], [3, 70]].map(([i, len]) => { const y = 226 + i * 21, x = 72 - i * 5; return `M${x} ${y}q${len * .55} -13 ${len} 5`; }).join('');
bake('book', 480, 372, 2, `
  <path d="M288 189Q262 193 240 208C204 180 128 176 66 194L28 322C96 304 188 308 240 340 292 308 384 304 452 322L414 194" stroke="${white}" stroke-width="7"/>
  <path d="M240 208V340" stroke="${white}" stroke-width="6"/>
  <path d="M25 336C94 318 186 322 240 354 294 322 386 318 455 336" stroke="${grey}" stroke-width="5"/>
  <path d="${text}" stroke="${grey}" stroke-width="5.5"/>
  <path d="M344 270V46M270 248H418" stroke="${grey}" stroke-width="5"/>
  <path d="M240 66Q344 386 448 66" stroke="${white}" stroke-width="8"/>
  <path d="M340 260 462 101" stroke="${orange}" stroke-width="7"/>
  <circle cx="388" cy="197" r="9" fill="${orange}"/>`, .85);

// The dashed frame, cut into nine by border-image: corners of 60, edges of three dashes.
const edge = 120, corner = 60, size = corner * 2 + edge, r = 40, m = 6, arc = r * Math.PI / 2;
const dashes = [];
for (let i = 0; i < 3; i++) { const a = corner + i * 40 + 8, b = a + 24; dashes.push(`M${a} ${m}H${b}M${a} ${size - m}H${b}M${m} ${a}V${b}M${size - m} ${a}V${b}`); }
const turn = (x, y, sx, sy) => `<path transform="translate(${x} ${y}) scale(${sx} ${sy})" d="M${m} ${m + r}A${r} ${r} 0 0 1 ${m + r} ${m}" stroke-dasharray="${arc * .36} ${arc * .28}"/>`;
bake('frame', size, size, 2, `<g stroke="#8b8a86" stroke-width="4"><path d="${dashes.join('')}"/>${turn(0, 0, 1, 1)}${turn(size, 0, -1, 1)}${turn(0, size, 1, -1)}${turn(size, size, -1, -1)}</g>`, .6);
