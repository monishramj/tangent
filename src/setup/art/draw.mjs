// Bakes the setup's chalk drawings (../paths.ts) into webp files here, and the small logo that opens the app into
// index.html. Run after changing a path: node src/setup/art/draw.mjs   Needs cwebp and Playwright's headless shell.
import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawings } from '../paths.ts';

const here = import.meta.dirname, tmp = mkdtempSync(path.join(os.tmpdir(), 'setup-art'));
const shell = process.env.CHROME ?? globSync(os.homedir() + '/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell').at(-1);
// The chalk of the films (packages/motion): a wavering edge, dust, and gaps where the chalk skipped.
const chalk = (w, h, k) => `<filter id="c" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".014" numOctaves="2" seed="4" result="a"/><feDisplacementMap in="SourceGraphic" in2="a" scale="${7 * k}" xChannelSelector="R" yChannelSelector="G" result="b"/><feTurbulence type="fractalNoise" baseFrequency=".15" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="b" in2="n" scale="${6 * k}" xChannelSelector="R" yChannelSelector="G" result="r"/><feGaussianBlur in="r" stdDeviation="${3 * k}" result="bl"/><feTurbulence type="fractalNoise" baseFrequency=".11 .26" numOctaves="3" seed="9" result="c"/><feComposite in="bl" in2="c" operator="arithmetic" k2="1" k3="${.7 * k}" k4="${-.72 * k}" result="m"/><feComponentTransfer in="m" result="d"><feFuncA type="linear" slope="3.4" intercept="0"/></feComponentTransfer><feComposite in="r" in2="d" operator="in"/></filter>`;
// The logo is solid inside; only its edge is chalk.
const edge = `<filter id="c" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency=".12" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4.5" xChannelSelector="R" yChannelSelector="G"/></filter>`;

function bake(name, scale, quality = 72) {
  const { size: [w, h], strokes, shapes } = drawings[name], file = path.join(tmp, name);
  const body = shapes ? `<path d="${shapes}" fill="#fefae0"/>` : strokes.map(([d, c, k]) => `<path d="${d}" stroke="${c}" stroke-width="${k}"/>`).join('');
  writeFileSync(`${file}.html`, `<style>*{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" fill="none" stroke-linecap="round" stroke-linejoin="round"><defs>${shapes ? edge : chalk(w, h, .8)}</defs><g filter="url(#c)">${body}</g></svg>`);
  execFileSync(shell, ['--hide-scrollbars', '--default-background-color=00000000', `--force-device-scale-factor=${scale}`, `--window-size=${w},${h}`, `--screenshot=${file}.png`, `file://${file}.html`], { stdio: 'ignore' });
  execFileSync('cwebp', ['-quiet', '-q', String(quality), '-alpha_q', String(quality), `${file}.png`, '-o', `${file}.webp`]);
  return readFileSync(`${file}.webp`);
}
for (const name of Object.keys(drawings)) writeFileSync(path.join(here, `${name}.webp`), bake(name, 2));

// The opening of the app is plain HTML, so the logo is on its way before any script has loaded.
const page = path.join(here, '../../../index.html'), { size: [w, h], strokes } = drawings.logo, total = 900;
const long = [370, 470, 246, 180, 1900].map(Math.sqrt), sum = long.reduce((a, b) => a + b);
let at = 100;
const lines = strokes.map(([d, , k], i) => {
  const ms = Math.round(total * long[i] / sum), line = `<path d="${d.replace(/\d+\.\d+/g, n => (+n).toFixed(1))}" pathLength="1" stroke-width="${k + 10}" style="animation-duration:${ms}ms;animation-delay:${Math.round(at)}ms"/>`;
  at += ms * .92;
  return line;
}).join('');
const svg = `<!--logo--><svg aria-hidden="true" width="132" height="132" viewBox="0 0 ${w} ${h}"><mask id="hand" maskUnits="userSpaceOnUse" width="${w}" height="${h}"><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round">${lines}</g></mask><image href="data:image/webp;base64,${bake('logo', 1, 60).toString('base64')}" width="${w}" height="${h}" mask="url(#hand)"/></svg><!--/logo-->`;
writeFileSync(page, readFileSync(page, 'utf8').replace(/<!--logo-->[^]*<!--\/logo-->/, () => svg));
