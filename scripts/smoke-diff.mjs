#!/usr/bin/env node
// Non-blocking Firefox/WebKit smoke of the existing component and feature specs (plan §7.4).
// Those specs were written for Chromium and some fail in other engines on the base commit; this
// script runs them and fails only on failures that are NOT in the recorded baseline list
// (tests/e2e/fixtures/smoke-baseline-failures.json). `--record` rewrites that list instead.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FIXTURE = new URL('../tests/e2e/fixtures/smoke-baseline-failures.json', import.meta.url);
const PROJECTS = ['smoke-firefox', 'smoke-webkit'];
const record = process.argv.includes('--record');

const out = join(mkdtempSync(join(tmpdir(), 'y11n-smoke-')), 'report.json');
const run = spawnSync('pnpm', ['exec', 'playwright', 'test', ...PROJECTS.map((p) => `--project=${p}`), '--reporter=json'], {
  env: { ...process.env, Y11N_SMOKE_ENGINES: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: out },
  stdio: ['ignore', 'ignore', 'inherit'],
});
let report;
try {
  report = JSON.parse(readFileSync(out, 'utf8'));
} catch {
  console.error(`smoke-diff: no JSON report (playwright exited ${run.status})`);
  process.exit(1);
}

/** project -> titles ("file > describe > test") of tests that did not pass */
const failures = Object.fromEntries(PROJECTS.map((p) => [p, new Set()]));
const totals = Object.fromEntries(PROJECTS.map((p) => [p, { passed: 0, failed: 0, skipped: 0 }]));
const walk = (suite, path) => {
  const here = suite.title ? [...path, suite.title] : path;
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests ?? []) {
      if (!(t.projectName in failures)) continue;
      const title = [...here, spec.title].join(' > ');
      if (t.status === 'skipped') totals[t.projectName].skipped++;
      else if (t.status === 'expected' || t.status === 'flaky') totals[t.projectName].passed++;
      else {
        totals[t.projectName].failed++;
        failures[t.projectName].add(title);
      }
    }
  }
  for (const s of suite.suites ?? []) walk(s, here);
};
for (const s of report.suites ?? []) walk(s, []);

if (record) {
  const data = Object.fromEntries(PROJECTS.map((p) => [p, [...failures[p]].sort()]));
  writeFileSync(FIXTURE, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`smoke-diff: recorded ${PROJECTS.map((p) => `${p} ${failures[p].size}`).join(', ')} failures`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(FIXTURE, 'utf8'));
let fresh = 0;
for (const p of PROJECTS) {
  const known = new Set(baseline[p] ?? []);
  const added = [...failures[p]].filter((t) => !known.has(t));
  const fixed = [...known].filter((t) => !failures[p].has(t));
  const { passed, failed, skipped } = totals[p];
  console.log(`${p}: ${passed} passed, ${failed} failed (${failed - added.length} known), ${skipped} skipped`);
  for (const t of added) console.log(`  NEW FAILURE: ${t}`);
  for (const t of fixed) console.log(`  now passing: ${t}`);
  fresh += added.length;
}
if (fresh) {
  console.error(`smoke-diff: ${fresh} new failure(s) vs ${FIXTURE.pathname}`);
  process.exit(1);
}
console.log('smoke-diff: no new failures');
