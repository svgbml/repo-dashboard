'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { spawn } = require('node:child_process');
const H = require('./history.js'), C = require('./crypt.js');
const rel = (assets, more = {}) => ({ draft: false, prerelease: false, tag_name: 'v1', published_at: '2026-01-01T00:00:00Z', html_url: 'https://x', assets, ...more });

test('days older than GitHub remembers stay, and today only grows', () => {
  const got = H.mergeDays({ '2026-01-01': [5, 2], '2026-01-20': [3, 1] }, [{ timestamp: '2026-01-21T00:00:00Z', count: 1, uniques: 1 }, { timestamp: '2026-01-20T00:00:00Z', count: 8, uniques: 4 }]);
  assert.deepEqual(got, { '2026-01-01': [5, 2], '2026-01-20': [8, 4], '2026-01-21': [1, 1] });
  assert.deepEqual(H.mergeDays(got, [{ timestamp: '2026-01-20T00:00:00Z', count: 0, uniques: 0 }]), got);
});

test('downloads: total survives a removed release, a new file counts, update files and drafts do not', () => {
  let d = H.mergeDownloads(undefined, [rel([{ id: 1, name: 'a.exe', download_count: 10 }, { id: 2, name: 'latest.yml', download_count: 99 }])], '2026-01-01');
  assert.equal(d.days['2026-01-01'], 10);
  d = H.mergeDownloads(d, [rel([{ id: 3, name: 'b.exe', download_count: 4 }]), rel([{ id: 4, name: 'c.exe', download_count: 7 }], { draft: true })], '2026-01-02');
  assert.equal(d.days['2026-01-02'], 14);
  d = H.mergeDownloads(d, [rel([{ id: 3, name: 'b.exe', download_count: 6 }])], '2026-01-02');
  assert.equal(d.days['2026-01-02'], 16);
  assert.deepEqual(H.series({ downloads: d }, 'downloads', '2026-01-03', 3).map(r => r.value), [null, 6, null]);
});

test('checks: pull requests, other branches and cancelled runs do not decide', () => {
  const run = (event, head_branch, conclusion, status = 'completed') => ({ event, head_branch, conclusion, status });
  const pick = runs => H.lastVerdict(runs, 'main')?.conclusion;
  assert.equal(pick([run('push', 'main', null, 'in_progress'), run('push', 'main', 'cancelled'), run('pull_request', 'fix', 'failure'), run('push', 'fix', 'failure'), run('push', 'main', 'success')]), 'success');
  assert.equal(pick([run('push', 'v1.2.0', 'failure'), run('push', 'main', 'success')]), 'failure');
  assert.equal(pick([run('pull_request', 'main', 'failure')]), undefined);
});

test('encryption: opens with the password only', async () => {
  const secret = await C.encrypt('{"é":1}', 'a long enough password');
  assert.equal(await C.decrypt(secret, 'a long enough password'), '{"é":1}');
  await assert.rejects(C.decrypt(secret, 'wrong'));
});

// The real collector against a pretend GitHub.
async function run(env, answers) {
  const server = http.createServer((q, s) => { const a = answers[decodeURIComponent(q.url.slice(1).split('?')[0])]; s.statusCode = a === undefined ? 404 : typeof a === 'number' ? a : 200; s.end(JSON.stringify(typeof a === 'object' ? a : {})); });
  await new Promise(r => server.listen(0, r));
  const clean = { ...process.env }; for (const k of ['GITHUB_REPOSITORY', 'REPOS', 'DASHBOARD_PASSWORD', 'NODE_USE_ENV_PROXY']) delete clean[k];
  const child = spawn(process.execPath, ['collect.js'], { cwd: __dirname, env: { ...clean, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, DASHBOARD_TOKEN: 'x', ...env } });
  let out = ''; child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
  const code = await new Promise(r => child.on('close', r)); server.close();
  return { code, out };
}
const today = new Date().toISOString().slice(0, 10);
const github = () => ({
  'repos/me/dash': { private: false }, 'user/repos': [{ id: 7, name: 'secret-project', full_name: 'me/secret-project', private: true, default_branch: 'main', stargazers_count: 0 }],
  'repos/me/secret-project/traffic/views': { uniques: 2, views: [{ timestamp: `${today}T00:00:00Z`, count: 3, uniques: 2 }] }, 'repos/me/secret-project/traffic/clones': { clones: [] },
  'repos/me/secret-project/traffic/popular/referrers': [], 'repos/me/secret-project/releases': [],
  'repos/me/secret-project/actions/workflows': { workflows: [{ id: 1, name: 'CI', state: 'active' }, { id: 2, name: 'Old', state: 'disabled_manually' }] },
  'repos/me/secret-project/actions/workflows/1/runs': { workflow_runs: [{ id: 9, event: 'push', head_branch: 'main', status: 'completed', conclusion: 'failure' }] },
  'repos/me/secret-project/actions/runs/9/jobs': { jobs: [{ steps: [] }] },
});

test('collector: saves encrypted, keeps old figures when a part fails, and never logs a private name', async () => {
  const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-')), file = path.join(DATA_DIR, 'history.enc'), DASHBOARD_PASSWORD = 'a long enough password';
  const read = async () => JSON.parse(await C.decrypt(new Uint8Array(fs.readFileSync(file)), DASHBOARD_PASSWORD));
  const env = { DATA_DIR, DASHBOARD_PASSWORD, GITHUB_REPOSITORY: 'me/dash' };
  assert.deepEqual(await run(env, github()), { code: 0, out: '1 repositories, 0 with problems\n' });
  assert.equal((await read()).repos[7].checks[0].notStarted, true);
  const second = await run(env, { ...github(), 'repos/me/secret-project/traffic/views': 403 });
  assert.equal(second.code, 1);
  assert.doesNotMatch(second.out, /secret-project/);
  const { views, errors } = (await read()).repos[7];
  assert.deepEqual([views[today], errors], [[3, 2], ['views: HTTP 403']]);
  const before = fs.readFileSync(file);
  assert.equal((await run({ ...env, DASHBOARD_PASSWORD: 'another password, wrong' }, github())).code, 1);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('collector: refuses to publish readable figures or to use a short password', async () => {
  const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-'));
  for (const DASHBOARD_PASSWORD of ['', 'short']) assert.equal((await run({ DATA_DIR, DASHBOARD_PASSWORD, GITHUB_REPOSITORY: 'me/dash' }, github())).code, 1);
  assert.deepEqual(fs.readdirSync(DATA_DIR), []);
});
