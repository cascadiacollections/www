import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { DAY_MS, certificateProblem, daysLeft, readStatus, statusProblem } from '../scripts/check-certificate.mjs';

const now = Date.parse('2026-12-12T19:00:00Z');
// The form Node gives for a certificate's end date.
const at = (days) =>
  new Date(now + days * DAY_MS).toUTCString().replace(/^\w+, (\d+) (\w+) (\d+) (.*)$/, '$2 $1 $4 $3');

test('daysLeft counts whole days and goes negative after the end', () => {
  assert.equal(daysLeft(at(30), now), 30);
  assert.equal(daysLeft(at(0.5), now), 0);
  assert.equal(daysLeft('Dec 12 16:54:50 2026 GMT', now), -1);
  assert.ok(Number.isNaN(daysLeft('not a date', now)));
});

test('a certificate with enough days left is good', () => {
  assert.equal(certificateProblem({ host: 'example.com', validTo: at(60), error: null }, 14, now), null);
  assert.equal(certificateProblem({ host: 'example.com', validTo: at(14), error: null }, 14, now), null);
});

test('a certificate close to its end is a problem', () => {
  const problem = certificateProblem({ host: 'example.com', validTo: at(13), error: null }, 14, now);
  assert.match(problem, /^example\.com: the certificate has 13 day\(s\) left .* fewer than 14$/);
});

test('a certificate that ran out says so, whatever the TLS error', () => {
  const problem = certificateProblem(
    { host: 'example.com', validTo: 'Dec 12 16:54:50 2026 GMT', error: 'CERT_HAS_EXPIRED' },
    14,
    now,
  );
  assert.equal(problem, 'example.com: the certificate ran out on Dec 12 16:54:50 2026 GMT');
});

test('a certificate for another name is a problem even with days left', () => {
  const problem = certificateProblem(
    { host: 'example.com', validTo: at(60), error: 'ERR_TLS_CERT_ALTNAME_INVALID' },
    14,
    now,
  );
  assert.match(problem, /not valid for this name \(ERR_TLS_CERT_ALTNAME_INVALID\)/);
});

test('a refused or missing certificate is a problem', () => {
  assert.equal(
    certificateProblem({ host: 'example.com', validTo: null, error: 'CERT_HAS_EXPIRED' }, 14, now),
    'example.com: no valid certificate (CERT_HAS_EXPIRED)',
  );
  assert.match(
    certificateProblem({ host: 'example.com', validTo: null, error: 'timed out' }, 14, now),
    /no valid certificate \(timed out\)/,
  );
  assert.match(
    certificateProblem({ host: 'example.com', validTo: 'garbage', error: null }, 14, now),
    /cannot read the end date/,
  );
});

test('the site must answer with a page or a redirect', () => {
  assert.equal(statusProblem('example.com', 200), null);
  for (const status of [201, 202, 203, 204, 205, 206, 207, 208, 226]) {
    assert.equal(statusProblem('example.com', status), `example.com: the site answered ${status}`);
  }
  for (const status of [301, 302, 303, 307, 308]) {
    assert.equal(statusProblem('www.example.com', status, '/home'), null);
  }
  for (const status of [300, 304, 305, 306]) {
    assert.equal(statusProblem('example.com', status), `example.com: the site answered ${status}`);
  }
  assert.equal(statusProblem('example.com', 526), 'example.com: the site answered 526');
  assert.equal(statusProblem('example.com', 404), 'example.com: the site answered 404');
  assert.match(statusProblem('example.com', 'no answer (ENOTFOUND)'), /no answer/);
});

test('a redirect needs a nonblank Location header', async (t) => {
  const host = 'example.com';
  const fetch = t.mock.method(globalThis, 'fetch');
  for (const headers of [{}, { Location: ' ' }, { Location: '/home' }]) {
    fetch.mock.mockImplementation(async () => new Response(null, { status: 302, headers }));
    const { status, location } = await readStatus(host);
    const problem = statusProblem(host, status, location);
    if (headers.Location === '/home') assert.equal(problem, null);
    else assert.match(problem, /302.*Location/);
  }
});

test('the check reads the certificate visitors get, not the old GitHub Pages origin', async () => {
  // Cloudflare Pages has served the site since 2026-12-12. GitHub Pages no
  // longer has the custom domain and will not renew its old certificate for
  // it, so reading that certificate would fail the day it runs low.
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../scripts/check-certificate.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /github\.io|ORIGIN/);
});

test('blank MIN_DAYS is a configuration error', () => {
  for (const value of ['', '   ']) {
    const result = spawnSync(process.execPath, [
      '--permission', '--allow-fs-read=.', 'scripts/check-certificate.mjs',
    ], {
      cwd: new URL('../', import.meta.url),
      env: { SITE_HOSTS: 'example.com', MIN_DAYS: value },
    });
    assert.equal(result.status, 2);
  }
});
