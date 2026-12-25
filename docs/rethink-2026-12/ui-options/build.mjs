// Puts the mock-ups together: node build.mjs → ../ui-options.html (one file, opens by double-click).
import { readFileSync as read, writeFileSync, readdirSync } from 'node:fs';
import * as icons from '@hugeicons/core-free-icons';
const at = p => new URL(p, import.meta.url), text = p => read(at(p), 'utf8');
const data = p => `data:image/png;base64,${read(at(p)).toString('base64')}`;
const root = '../../../';
const parts = readdirSync(at('./')).filter(f => /^\d.*\.js$/.test(f)).sort().map(f => text('./' + f)).join('\n');
const used = [...new Set([...parts.matchAll(/\b([A-Z][A-Za-z0-9]+Icon)\b/g)].map(m => m[1]))];
const svg = name => { if (!icons[name]) throw new Error(`No icon ${name}`); return icons[name].map(([tag, { key, ...a }]) => `<${tag} ${Object.entries(a).map(([k, v]) => `${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${v}"`).join(' ')}/>`).join(''); };
let views = text(root + 'src/home/views.css').replace(/url\(\.\/chalk\/(\w)\.png\)/g, (_, n) => `url(${data(`${root}src/home/chalk/${n}.png`)})`)
  .replace('@media(max-width:1180px) { .tl-app {', '@media all { .tl-app {').replace(/@media\((max-width:960px|min-width:1700px)\) \{.*\}\n/g, '');
const index = text(root + 'src/index.css'), tokens = index.match(/:root \{[\s\S]*?\n\}/)[0], menus = index.match(/@layer components \{([\s\S]*?)\n\}\n/)[1] + index.slice(index.indexOf('.ui-field:focus-visible'));
const paths = Object.fromEntries([...text(root + 'src/home/drawings.tsx').matchAll(/^  (\w+): \['([^']+)', '([^']+)'\]/gm)].map(m => [m[1], [m[2], m[3]]]));
writeFileSync(at('../ui-options.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Tangent UI options</title>
<style>${tokens}\n${menus}\n${views}\n${text('./page.css')}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="chalk" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="2" seed="4"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter></svg>
<div id="page"></div><script>const ICONS=${JSON.stringify(Object.fromEntries(used.map(n => [n, svg(n)])))},PATHS=${JSON.stringify(paths)},LOGO=${JSON.stringify(data(root + 'assets/tangent-icon.png'))};\n${parts}</script></body></html>`);
console.log('ok', used.length, 'icons');
