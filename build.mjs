// Optional build: checks games.json and writes dist/index.html with the CSS, script and data inlined.
// The site also works without it: index.html, style.css, app.js and games.json run as they are.
// No dependencies, Node 18+.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(join(root, p), 'utf8');

const raw = JSON.parse(read('games.json'));
const settings = {
  title: 'Games',
  description: 'Play games.',
  counterUrl: '',
  presenceTtl: 90,
  maxSession: 90,
  links: { games: './', chat: '#' },
  tabNames: ['Games'],
  ...raw.settings,
};
// A GitHub repository variable named COUNTER_URL overrides games.json
if (process.env.COUNTER_URL) settings.counterUrl = process.env.COUNTER_URL.trim();

/* ---------- Validate, so a typo is caught before it goes live ---------- */
const errors = [];
const ids = new Set();
const isUrl = v => typeof v === 'string' && (/^https?:\/\//.test(v) || /^[\w./-]+$/.test(v));

if (!Array.isArray(raw.games)) errors.push('games.json: "games" must be a list');
const games = (raw.games || []).map((g, i) => {
  const at = `games[${i}]${g && g.name ? ` (${g.name})` : ''}`;
  if (!g || typeof g !== 'object') { errors.push(`${at}: must be an object`); return null; }
  if (!/^[a-z0-9-]+$/.test(g.id || '')) errors.push(`${at}: "id" must use lowercase letters, numbers and dashes`);
  if (ids.has(g.id)) errors.push(`${at}: duplicate id "${g.id}"`);
  ids.add(g.id);
  if (!g.name || typeof g.name !== 'string') errors.push(`${at}: "name" is required`);
  if (!isUrl(g.url)) errors.push(`${at}: "url" must be an http(s) link or a relative path`);
  if (!isUrl(g.image)) errors.push(`${at}: "image" must be an http(s) link or a path like images/foo.png`);
  if (g.tags !== undefined && !(Array.isArray(g.tags) && g.tags.every(t => typeof t === 'string'))) errors.push(`${at}: "tags" must be a list of words`);
  if (!['play', 'download'].includes(g.action)) errors.push(`${at}: "action" must be "play" or "download"`);
  for (const k of ['developer', 'released']) if (g[k] !== undefined && typeof g[k] !== 'string') errors.push(`${at}: "${k}" must be text`);
  if (g.screenshots !== undefined && !(Array.isArray(g.screenshots) && g.screenshots.every(isUrl))) errors.push(`${at}: "screenshots" must be a list of links or paths`);
  return { ...g, description: String(g.description || ''), tags: g.tags || [] };
}).filter(Boolean);

if (settings.counterUrl && !/^https:\/\//.test(settings.counterUrl)) errors.push('counterUrl must start with https://');
const adm = settings.admin || {};
if (adm.apiKey && !adm.email) errors.push('admin.email is required when admin.apiKey is set');
if (adm.apiKey && !settings.counterUrl) errors.push('admin needs counterUrl (the database address)');
if (errors.length) {
  console.error('Build failed:\n - ' + errors.join('\n - '));
  process.exit(1);
}

/* ---------- Assemble ---------- */
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const minCss = css => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/\s*:\s*/g, ':').replace(/;}/g, '}').trim();

// Open connections to image hosts early (the first 3 hosts)
const origins = [...new Set(games.map(g => { try { return new URL(g.image).origin; } catch { return null; } }).filter(Boolean))].slice(0, 3);
const data = JSON.stringify({ settings, games }).replace(/</g, '\\u003c');

let html = read('index.html');
const swap = (from, to) => {
  if (!html.includes(from)) { console.error(`Build failed: index.html no longer contains: ${from}`); process.exit(1); }
  html = html.replace(from, () => to);
};
swap('<title>Games</title>', `<title>${esc(settings.title)}</title>`);
swap('content="Play games."', `content="${esc(settings.description)}"`);
swap('<link rel="stylesheet" href="style.css">', origins.map(o => `<link rel="preconnect" href="${esc(o)}">\n`).join('') + `<style>${minCss(read('style.css'))}</style>`);
swap('<noscript></noscript>', `<noscript><ul>${games.map(g => `<li><a href="${esc(g.url)}">${esc(g.name)}</a></li>`).join('')}</ul></noscript>`);
swap('<script src="app.js" defer></script>',
  `<script type="application/json" id="data">${data}</script>\n<script>${read('app.js').replace(/<\/script/gi, '<\\/script')}</script>`);

const out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, '.nojekyll'), '');
cpSync(join(root, 'logo.svg'), join(out, 'logo.svg'));
if (existsSync(join(root, 'images'))) cpSync(join(root, 'images'), join(out, 'images'), { recursive: true });

console.log(`Built dist/index.html: ${games.length} games, ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB` +
  (settings.counterUrl ? ', live player counts on' : ', live player counts off (no counterUrl)'));
