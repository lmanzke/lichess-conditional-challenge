// Takes the screenshots of the README into docs/screenshots/, from the built extension in dist/ (run `bun run build` first).
// Everything the extension talks to is made up: the extension storage, the lichess API and a bare imitation of the challenge menu,
// so the screenshots show the real options page and the real panel with example data, not a real account.
//
// Needs Playwright and a Chromium, which are not dependencies of the project:
//   PLAYWRIGHT_PATH=/path/to/node_modules/ CHROMIUM_PATH=/path/to/chrome bun scripts/screenshots.mjs
// (both are optional if `playwright` can be resolved from here and its own Chromium is installed).
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.PLAYWRIGHT_PATH ?? import.meta.url);
const { chromium } = require('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = root + 'dist/';
const out = root + 'docs/screenshots/';
await mkdir(out, { recursive: true });

// --- Example profiles, in the stored format (see docs/adr/0001-versioned-profile-storage-under-new-keys.md)
const rule = (field, relation, value, silent = false) => ({ field, relation, value, silent });
const profile = (id, name, ruleTree) => ({ version: 2, id, name, ruleTree });

const blitz = profile('blitz', 'Blitz evenings', {
  combinator: 'AND',
  children: [
    rule('speed', 'in', ['blitz', 'rapid']),
    rule('rating', 'between', [1200, 1800]),
    rule('provisional', 'equal', 0),
    rule('bot', 'equal', 0, true),
    { combinator: 'OR', children: [rule('team-name', 'in', 'lichess-swiss;chess-club-berlin'), rule('encounters', 'less', 3)] },
  ],
});
const bullet = profile('bullet', 'Bullet only', { combinator: 'AND', children: [rule('speed', 'in', ['bullet', 'ultraBullet']), rule('rated', 'equal', 1)] });
const correspondence = profile('corr', 'Correspondence', { combinator: 'AND', children: [rule('timecontrolType', 'in', ['correspondence']), rule('rating', 'greater_or_equal', 1500)] });
const profiles = [blitz, bullet, correspondence];

const storage = {
  lichessProfiles2: { version: 2, activeId: 'blitz', ids: profiles.map(p => p.id) },
  ...Object.fromEntries(profiles.map(p => [`lichessProfile2:${p.id}`, p])),
};

// An in-memory stand-in for chrome.storage.sync
const chromeStub = `(() => {
  const d = ${JSON.stringify(storage)};
  const l = [];
  const copy = v => JSON.parse(JSON.stringify(v));
  window.chrome = { storage: {
    onChanged: { addListener: f => l.push(f), removeListener() {} },
    sync: {
      async get(k) { const ks = k == null ? Object.keys(d) : [k].flat(); return Object.fromEntries(ks.filter(x => x in d).map(x => [x, copy(d[x])])); },
      async set(o) { Object.assign(d, copy(o)); l.forEach(f => f(o, 'sync')); },
      async remove(k) { [k].flat().forEach(x => delete d[x]); },
    },
  } };
})();`;

// --- The made-up lichess
const challenges = [
  { id: 'a1b2c3d4', name: 'alice', rating: 1650, speed: 'blitz', limit: 180, increment: 2 },
  { id: 'e5f6a7b8', name: 'bob', rating: 1950, speed: 'blitz', limit: 300, increment: 0 },
  { id: 'c9d0e1f2', name: 'carol', rating: 1400, speed: 'bullet', limit: 60, increment: 0 },
  { id: 'a3b4c5d6', name: 'stockfish-lite', rating: 1500, speed: 'blitz', limit: 300, increment: 3, title: 'BOT' },
  { id: 'e7f8a9b0', name: 'dave', rating: 1300, speed: 'rapid', limit: 600, increment: 5 },
];
const teamsOf = { alice: [{ id: 'lichess-swiss', name: 'Lichess Swiss', nbMembers: 5821 }] };
const games = { alice: 1, dave: 8 };

const challengeHtml = c => `
  <div class="challenge">
    <a class="user-link" href="/@/${c.name}">${c.name}</a>
    <form action="/challenge/${c.id}/accept"></form>
    <button class="accept">Accept</button><button class="decline">Decline</button>
    <select class="decline-reason"><option value=""></option></select>
  </div>`;

const lichessPage = `<!doctype html><html lang="en"><body style="margin:0;background:#161512;font:14px system-ui">
  <button id="challenge-toggle" style="display:none"></button>
  <div id="challenge-app" class="rendered" style="width:380px;margin:24px;background:#fff">
    <div class="challenges" style="display:none">${challenges.map(challengeHtml).join('')}</div>
  </div></body></html>`;

const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const routeLichess = async context => {
  await context.route('https://lichess.org/api/team/*', route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split('/').pop());
    json(route, { id, name: id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()), nbMembers: 1200 + id.length * 37 });
  });
};

const serveDist = async context =>
  context.route('http://extension.test/**', route => {
    const file = dist + new URL(route.request().url()).pathname.slice(1);
    try {
      const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
      route.fulfill({ body: readFileSync(file), contentType: type });
    } catch {
      route.fulfill({ status: 404 });
    }
  });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
const watch = page => page.on('pageerror', e => errors.push(e.message));

// --- The options page, light and dark
for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1040, height: 1290 }, deviceScaleFactor: 2 });
  await routeLichess(context);
  await serveDist(context);
  await context.addInitScript(chromeStub);
  const page = await context.newPage();
  watch(page);
  await page.goto('http://extension.test/options/options.html');
  await page.waitForSelector('.team-checks li');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}options-${scheme}.png` });
  await context.close();
}

// --- The panel in the challenge menu, after "Preview"
{
  const context = await browser.newContext({ viewport: { width: 440, height: 520 }, deviceScaleFactor: 2 });
  await context.route('http://lichess.test/**', route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: lichessPage });
    if (path === '/dasher') return json(route, { user: { id: 'me' } });
    if (path === '/challenge') {
      return json(route, {
        in: challenges.map(c => ({
          id: c.id,
          challenger: { id: c.name, rating: c.rating, ...(c.title ? { title: c.title } : {}) },
          rated: true,
          variant: { key: 'standard' },
          timeControl: { type: 'clock', limit: c.limit, increment: c.increment },
          speed: c.speed,
          color: 'random',
        })),
      });
    }
    if (path.startsWith('/api/team/of/')) return json(route, teamsOf[path.split('/').pop()] ?? []);
    if (path.startsWith('/api/crosstable/')) return json(route, { nbGames: games[path.split('/')[3]] ?? 0 });
    return route.fulfill({ status: 404 });
  });
  await context.addInitScript(chromeStub);
  const page = await context.newPage();
  watch(page);
  await page.goto('http://lichess.test/');
  await page.addStyleTag({ path: dist + 'challenge/challenge.css' });
  await page.addScriptTag({ path: dist + 'challenge/challenge.js' });
  await page.waitForSelector('.extender');
  await page.click('.extender button:text-is("Preview")');
  await page.waitForSelector('.preview li');
  await page.waitForFunction(() => document.querySelectorAll('.preview li').length === 5);
  await page.mouse.move(0, 0);
  await page.locator('.extender').screenshot({ path: `${out}panel-preview.png` });
  await context.close();
}

await browser.close();
if (errors.length > 0) {
  console.error('Errors in the pages:', errors);
  process.exit(1);
}
console.log('Screenshots written to docs/screenshots/');
