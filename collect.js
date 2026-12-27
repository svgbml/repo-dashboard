'use strict';
// Reads the figures of every repository from GitHub and adds them to the history in data/.
//   DASHBOARD_TOKEN     read-only token (see README)
//   DASHBOARD_PASSWORD  encrypts the history (data/history.enc); required in a public repository
//   REPOS               optional: only these, as owner/name,owner/name
const fs = require('node:fs');
const path = require('node:path');
const H = require('./history.js');
const { encrypt, decrypt } = require('./crypt.js');
const DIR = process.env.DATA_DIR || 'data';
const PLAIN = path.join(DIR, 'history.json'), SECRET = path.join(DIR, 'history.enc');
const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const token = process.env.DASHBOARD_TOKEN;

async function get(path, tries = 3) {
  let res, reason;
  try {
    res = await fetch(`${API}/${path}`, { headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'repo-dashboard', ...(token && { authorization: `Bearer ${token}` }) }, signal: AbortSignal.timeout(30000) });
    if (res.ok) return await res.json();
    reason = `HTTP ${res.status}`;
  } catch (e) { reason = e.message; }
  const temporary = !res || res.ok || res.status >= 500 || res.status === 429;
  if (temporary && tries > 1) { await new Promise(r => setTimeout(r, (4 - tries) * 2000)); return get(path, tries - 1); }
  throw Object.assign(new Error(reason), { status: res?.status });
}

async function all(path) {
  const rows = [];
  for (let page = 1; ; page++) {
    const part = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    rows.push(...part);
    if (part.length < 100) return rows;
  }
}

async function checks(base, branch) {
  const found = [];
  const { workflows } = await get(`${base}/actions/workflows?per_page=100`);
  for (const w of workflows.filter(w => w.state === 'active')) {
    const runs = async query => H.lastVerdict((await get(`${base}/actions/workflows/${w.id}/runs?per_page=30${query}`)).workflow_runs, branch);
    const run = await runs('') || await runs(`&branch=${encodeURIComponent(branch)}`);
    if (!run) continue;
    const result = H.check(w, run);
    // No steps at all: GitHub refused to start the job, which points to the account and not to the code.
    if (!result.ok) result.notStarted = (await get(`${base}/actions/runs/${run.id}/jobs`)).jobs.every(j => !j.steps?.length);
    found.push(result);
  }
  return found;
}

async function update(info, old = {}, today) {
  const base = `repos/${info.full_name}`;
  const repo = { ...old, name: info.name, url: info.html_url, private: info.private, archived: info.archived, fork: info.fork,
    about: info.description, site: info.homepage || null, pushed: info.pushed_at, stars: info.stargazers_count, errors: [] };
  delete repo.gone;
  // Each part stands alone: when one fails, the previous figures of that part stay.
  const part = async (name, work) => { try { await work(); } catch (e) { repo.errors.push(`${name}: ${e.message}`); } };
  await Promise.all([
    part('views', async () => { const v = await get(`${base}/traffic/views`); repo.views = H.mergeDays(old.views, v.views); repo.visitors14 = v.uniques; }),
    part('clones', async () => { repo.clones = H.mergeDays(old.clones, (await get(`${base}/traffic/clones`)).clones); }),
    part('referrers', async () => { repo.referrers = (await get(`${base}/traffic/popular/referrers`)).map(r => [r.referrer, r.count, r.uniques]); }),
    part('releases', async () => { const r = await all(`${base}/releases`); repo.downloads = H.mergeDownloads(old.downloads, r, today); repo.release = H.latestRelease(r); }),
    part('checks', async () => { repo.checks = await checks(base, info.default_branch); }),
  ]);
  return repo;
}

// A damaged history or a wrong password must stop the run, never be replaced by an empty history.
async function load(password) {
  if (password && fs.existsSync(SECRET)) {
    const text = await decrypt(new Uint8Array(fs.readFileSync(SECRET)), password).catch(() => { throw new Error('DASHBOARD_PASSWORD does not open data/history.enc'); });
    return JSON.parse(text);
  }
  if (!password && fs.existsSync(SECRET)) throw new Error('data/history.enc needs DASHBOARD_PASSWORD');
  return fs.existsSync(PLAIN) ? JSON.parse(fs.readFileSync(PLAIN, 'utf8')) : { repos: {} };
}

async function save(history, password) {
  // One line per repository keeps the daily change readable in git.
  const lines = Object.entries(history.repos).map(([id, r]) => `${JSON.stringify(id)}:${JSON.stringify(r)}`);
  const text = `{"updated":${JSON.stringify(history.updated)},"repos":{\n${lines.join(',\n')}\n}}\n`;
  const file = password ? SECRET : PLAIN;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(`${file}.tmp`, password ? await encrypt(text, password) : text);
  fs.renameSync(`${file}.tmp`, file);
  if (password) fs.rmSync(PLAIN, { force: true });
}

async function main() {
  const password = process.env.DASHBOARD_PASSWORD || '', here = process.env.GITHUB_REPOSITORY;
  if (!token && !process.env.REPOS) throw new Error('DASHBOARD_TOKEN is missing; see README');
  if (password && password.length < 16) throw new Error('DASHBOARD_PASSWORD must have at least 16 characters: anyone can download the encrypted file and keep guessing');
  if (!password && here && (await get(`repos/${here}`)).private !== true) throw new Error('This repository is public: set DASHBOARD_PASSWORD first, or the names and figures of private repositories become public');
  const history = await load(password);
  const only = process.env.REPOS?.split(',').filter(Boolean);
  const list = only ? await Promise.all(only.map(name => get(`repos/${name}`))) : await all('user/repos?affiliation=owner');
  if (!list.length) throw new Error('The token gives access to no repositories');
  const now = new Date().toISOString(), today = now.slice(0, 10);
  for (const info of list) history.repos[info.id] = await update(info, history.repos[info.id], today);
  if (!only) for (const [id, repo] of Object.entries(history.repos)) if (!list.some(r => String(r.id) === id)) repo.gone = true;
  history.updated = now;
  await save(history, password);
  const problems = Object.values(history.repos).filter(r => !r.gone && r.errors.length);
  console.log(`${list.length} repositories, ${problems.length} with problems`);
  // The log of a public repository is public too.
  for (const r of problems) console.log(`- ${r.private ? '(private repository)' : r.name}: ${r.errors.join('; ')}`);
  if (problems.length) process.exitCode = 1;   // GitHub then mails that the run failed; the good figures are saved
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1; });
module.exports = { update, main };
