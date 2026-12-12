#!/usr/bin/env node
// Fails when the site's certificate is close to its end, or when the site
// does not answer.
//
// The site is GitHub Pages behind Cloudflare. GitHub Pages renews its own
// Let's Encrypt certificate, and that can fail without any notice. On
// 2026-12-12 the certificate ran out, and Cloudflare answered 526 for every
// request that was not in its cache. Cached pages kept loading, so nobody saw
// it. This check looks at the certificate at GitHub Pages directly, and asks
// for a page that cannot come from a cache.
//
// Settings (environment):
//   SITE_HOSTS    names a visitor uses, separated by spaces
//   ORIGIN        the GitHub Pages host behind them
//   ORIGIN_HOSTS  names whose certificate is also read at ORIGIN. Only the
//                 Pages custom domain: GitHub drops a name from its
//                 certificate when the name stops pointing at GitHub, as www
//                 does while Cloudflare redirects it.
//   MIN_DAYS      fail when a certificate has fewer days left than this

import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

export const DAY_MS = 86_400_000;

// Say who is asking.
export const USER_AGENT = 'cascadiacollections-certificate-check (+https://github.com/cascadiacollections/www)';

/** Whole days until `validTo`; negative when it is in the past. */
export function daysLeft(validTo, now = Date.now()) {
  const end = Date.parse(validTo);
  if (Number.isNaN(end)) {
    return Number.NaN;
  }
  return Math.floor((end - now) / DAY_MS);
}

/** The problem with a certificate, or null when it is good. */
export function certificateProblem({ host, validTo, error }, minDays, now = Date.now()) {
  if (!validTo) {
    return `${host}: no valid certificate (${error ?? 'no answer'})`;
  }
  const days = daysLeft(validTo, now);
  if (Number.isNaN(days)) {
    return `${host}: cannot read the end date "${validTo}"`;
  }
  if (days < 0) {
    return `${host}: the certificate ran out on ${validTo}`;
  }
  if (error) {
    return `${host}: the certificate is not valid for this name (${error})`;
  }
  if (days < minDays) {
    return `${host}: the certificate has ${days} day(s) left (${validTo}), fewer than ${minDays}`;
  }
  return null;
}

/** The problem with an HTTP status from the site, or null when it is good. */
export function statusProblem(host, status) {
  if (Number.isInteger(status) && status >= 200 && status < 400) {
    return null;
  }
  return `${host}: the site answered ${status}`;
}

/**
 * Read the certificate that `origin` serves for `host`. Node checks it as a
 * browser would; one that is expired or for another name comes back as an
 * error code (CERT_HAS_EXPIRED, ERR_TLS_CERT_ALTNAME_INVALID) and no date.
 */
export function readCertificate(host, origin, timeoutMs = 15_000) {
  return new Promise((resolve) => {
    const socket = tls.connect({ host: origin, port: 443, servername: host, timeout: timeoutMs }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve({ host, validTo: cert?.valid_to ?? null, error: null });
    });
    socket.on('timeout', () => socket.destroy(new Error('timed out')));
    socket.on('error', (err) => resolve({ host, validTo: null, error: err.code ?? err.message }));
  });
}

/** Ask the public site for a page no cache can hold. */
export async function readStatus(host, timeoutMs = 20_000) {
  try {
    const response = await fetch(`https://${host}/?certificate-check=${Date.now()}`, {
      redirect: 'manual',
      headers: { 'user-agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, mitigated: response.headers.get('cf-mitigated') };
  } catch (err) {
    return { status: `no answer (${err.cause?.code ?? err.message})`, mitigated: null };
  }
}

async function main() {
  const list = (value) => value.split(/\s+/).filter(Boolean);
  const hosts = list(process.env.SITE_HOSTS ?? 'cascadiacollections.com www.cascadiacollections.com');
  const origin = process.env.ORIGIN ?? 'cascadiacollections.github.io';
  const originHosts = list(process.env.ORIGIN_HOSTS ?? 'cascadiacollections.com');
  const minDays = Number(process.env.MIN_DAYS ?? 14);
  if (hosts.length === 0 || !Number.isInteger(minDays) || minDays < 0) {
    console.error('SITE_HOSTS must name a host and MIN_DAYS must be a whole number, 0 or more.');
    return 2;
  }

  const problems = [];
  const check = async (label, host, connectTo) => {
    const certificate = await readCertificate(host, connectTo);
    const problem = certificateProblem({ ...certificate, host: label }, minDays);
    if (problem) {
      problems.push(problem);
    } else {
      console.log(`${label}: certificate good for ${daysLeft(certificate.validTo)} more day(s)`);
    }
  };

  // What a visitor gets: the certificate each name presents, and a page.
  for (const host of hosts) {
    await check(host, host, host);
    const { status, mitigated } = await readStatus(host);
    const siteProblem = statusProblem(host, status);
    if (mitigated) {
      // Cloudflare stopped this client itself (it challenges GitHub's
      // runners), so the answer says nothing about the site. The certificate
      // checks do not pass through it.
      console.log(`::warning::${host}: Cloudflare answered ${status} itself (${mitigated}); the page was not read`);
    } else if (siteProblem) {
      problems.push(siteProblem);
    } else {
      console.log(`${host}: the site answered ${status}`);
    }
  }
  // What GitHub Pages holds. When Cloudflare is in front of a name, the
  // visitor sees Cloudflare's certificate, and only this shows the one
  // behind it getting old.
  for (const host of originHosts) {
    await check(`${host} at ${origin}`, host, origin);
  }

  for (const problem of problems) {
    console.error(`::error::${problem}`);
  }
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
