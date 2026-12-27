'use strict';
// Pure functions: turn GitHub answers into the stored history, and the history into numbers. No network, no files.

const FAILED = ['failure', 'timed_out', 'startup_failure', 'action_required'];
const NO_VERDICT = ['cancelled', 'skipped', 'neutral', 'stale'];
// Files that programs fetch by themselves (update checks, checksums) say nothing about people downloading.
const NOT_A_DOWNLOAD = /\.(ya?ml|json|sig|asc|sha\d*|md5|blockmap)$/i;

// GitHub sends the last 14 days again on every call. Counts only go up, so the highest value of a day is the final one.
function mergeDays(old = {}, rows = []) {
  const days = { ...old };
  for (const { timestamp, count, uniques } of rows) {
    const day = timestamp.slice(0, 10), [c, u] = days[day] || [0, 0];
    days[day] = [Math.max(c, count), Math.max(u, uniques)];
  }
  return Object.fromEntries(Object.entries(days).sort(([a], [b]) => (a < b ? -1 : 1)));
}

// Only running totals exist for downloads. Adding the increase per file keeps the total right when a release is removed.
function mergeDownloads(old = {}, releases, today) {
  const assets = { ...old.assets }, days = { ...old.days };
  let total = Object.values(days).at(-1) || 0;
  for (const release of releases) {
    if (release.draft) continue;
    for (const { id, name, download_count: n } of release.assets) {
      if (NOT_A_DOWNLOAD.test(name)) continue;
      total += Math.max(0, n - (assets[id] || 0));
      assets[id] = Math.max(n, assets[id] || 0);
    }
  }
  days[today] = total;
  return { assets, days };
}

function latestRelease(releases) {
  const r = releases.filter(x => !x.draft && !x.prerelease).sort((a, b) => (a.published_at < b.published_at ? 1 : -1))[0];
  return r ? { tag: r.tag_name, date: r.published_at, url: r.html_url,
    downloads: r.assets.filter(a => !NOT_A_DOWNLOAD.test(a.name)).reduce((s, a) => s + a.download_count, 0) } : null;
}

// The last run with a verdict that belongs to the published code: the default branch, a release or a version tag.
function lastVerdict(runs, branch) {
  return runs.find(r => r.status === 'completed' && r.conclusion && !NO_VERDICT.includes(r.conclusion)
    && !/^pull_request/.test(r.event)
    && (r.head_branch === branch || r.event === 'release' || /^v?\d+\.\d/.test(r.head_branch || '')));
}

const check = (workflow, run) => ({ name: workflow.name, ok: !FAILED.includes(run.conclusion), result: run.conclusion, date: run.updated_at, url: run.html_url });

const shift = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

// One value per day for the last n days up to and including `today`; null = not measured.
function series(repo, metric, today, n) {
  const totals = repo.downloads?.days || {}, dates = Object.keys(totals);
  return Array.from({ length: n }, (_, i) => {
    const day = shift(today, i - n + 1);
    if (metric !== 'downloads') return { day, value: repo[metric]?.[day]?.[0] ?? null };
    const at = dates.indexOf(day);
    return { day, value: at > 0 ? totals[day] - totals[dates[at - 1]] : null };
  });
}

const sum = rows => rows.reduce((s, r) => s + (r.value || 0), 0);
const totalDownloads = repo => Object.values(repo.downloads?.days || {}).at(-1) || 0;
const firstDay = (repos, metric) => repos.flatMap(r => Object.keys((metric === 'downloads' ? r.downloads?.days : r[metric]) || {})).sort()[0];
const failing = repo => (repo.archived || repo.gone ? [] : (repo.checks || []).filter(c => !c.ok));

if (typeof module !== 'undefined') module.exports = { mergeDays, mergeDownloads, latestRelease, lastVerdict, check, shift, series, sum, totalDownloads, firstDay, failing };
