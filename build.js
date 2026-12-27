'use strict';
// Makes dist/Repo-dashboard.html: the page with the current figures in one file that opens with a double click.
// The figures in it are NOT encrypted, so dist/ stays out of git.
const fs = require('node:fs');
const { decrypt } = require('./crypt.js');
(async () => {
  const data = fs.existsSync('data/history.enc') ? await decrypt(new Uint8Array(fs.readFileSync('data/history.enc')), process.env.DASHBOARD_PASSWORD || '') : fs.readFileSync('data/history.json', 'utf8');
  const html = fs.readFileSync('index.html', 'utf8')
    .replace('<script id="data" type="application/json"></script>', () => `<script id="data" type="application/json">${JSON.stringify(JSON.parse(data)).replace(/</g, '\\u003c')}</script>`)
    .replace(/<script src="(.+?)"><\/script>/g, (_, f) => `<script>\n${fs.readFileSync(f, 'utf8')}</script>`);
  fs.mkdirSync('dist', { recursive: true });
  fs.writeFileSync('dist/Repo-dashboard.html', html);
})();
