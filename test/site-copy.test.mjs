import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import vm from "node:vm";

function read(name) {
  return readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
}

function between(html, open, close) {
  const start = html.indexOf(open);
  assert.notEqual(start, -1, open);
  const from = start + open.length;
  const end = html.indexOf(close, from);
  assert.notEqual(end, -1, close);
  return html.slice(from, end);
}

function hasHttpsLink(html, { hostname, pathname, hash = "" }) {
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    let url;
    try {
      url = new URL(match[1]);
    } catch {
      continue;
    }
    if (
      url.protocol === "https:" &&
      url.hostname === hostname &&
      url.pathname === pathname &&
      url.hash === hash
    ) {
      return true;
    }
  }
  return false;
}

const privacy = read("privacy.html");
const home = read("index.html");

describe("privacy policy", () => {
  it("describes Google Analytics on the studio site as of December 12, 2026", () => {
    assert.match(privacy, /Last updated December 12, 2026/);
    assert.match(privacy, /studio website at cascadiacollections\.com/);
    assert.match(privacy, /cc-promo-bf2026/);
    assert.match(privacy, /Cloudflare Pages hosts the site/);
    assert.doesNotMatch(privacy, /GitHub Pages/);
    assert.match(privacy, /Google Analytics 4/);
    assert.match(privacy, /G-9WN6VGT40V/);
    assert.match(privacy, /_ga_9WN6VGT40V/);
    assert.match(privacy, /as its processor/);
    assert.match(privacy, /opt out/);
    assert.doesNotMatch(privacy, /Cloudflare Web Analytics/);
    assert.doesNotMatch(privacy, /do not set cookies/);
    assert.doesNotMatch(privacy, /do not run analytics|do not add tracking/i);
    assert.doesNotMatch(privacy, /Termly|February 15, 2026|prize/i);
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "tools.google.com",
        pathname: "/dlpage/gaoptout",
      }),
      true,
    );
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "policies.google.com",
        pathname: "/privacy",
      }),
      true,
    );
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "policies.google.com",
        pathname: "/technologies/partner-sites",
      }),
      true,
    );
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "business.safety.google",
        pathname: "/adsprocessorterms/",
      }),
      true,
    );
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "business.safety.google",
        pathname: "/adsservices",
      }),
      true,
    );
    assert.equal(
      hasHttpsLink(privacy, {
        hostname: "myactivity.google.com",
        pathname: "/",
      }),
      true,
    );
  });

  it("points at the ShoutKit privacy pages and keeps a plain mailto", () => {
    const host = "cascadiacollections.github.io";
    assert.equal(hasHttpsLink(privacy, { hostname: host, pathname: "/shoutkit/", hash: "#privacy" }), true);
    assert.equal(hasHttpsLink(privacy, { hostname: host, pathname: "/shoutkit-android/privacy/" }), true);
    assert.equal(
      hasHttpsLink(privacy, { hostname: host, pathname: "/shoutkit-android/privacy/play/" }),
      true,
    );
    assert.match(
      privacy,
      /<!--email_off--><a href="mailto:kevin@cascadiacollections.com">kevin@cascadiacollections.com<\/a><!--\/email_off-->/,
    );
    assert.doesNotMatch(privacy, /\[email&#160;protected\]|cfemail|email-decode/);
  });

  it("keeps every mailto link on every page out of Cloudflare's email obfuscation", () => {
    // Cloudflare rewrites a bare address into "[email protected]" and a link to
    // /cdn-cgi/l/email-protection, which needs its own script to read.
    for (const name of ["index.html", "privacy.html", "sir-privacy.html", "404.html"]) {
      const html = read(name);
      const links = [...html.matchAll(/<a\b[^>]*href="mailto:[^"]*"[^>]*>[\s\S]*?<\/a>/g)];
      const wrapped = [...html.matchAll(/<!--email_off-->(<a\b[^>]*href="mailto:[^"]*"[^>]*>[\s\S]*?<\/a>)<!--\/email_off-->/g)];
      assert.equal(wrapped.length, links.length, `${name}: a mailto link outside <!--email_off-->`);
    }
  });

  it("keeps HTML comments so the Cloudflare email_off markers survive the build", () => {
    const pkg = JSON.parse(read("package.json"));
    assert.equal(pkg.htmlnano.removeComments, false);
  });

  it("uses the extensionless privacy URL that Cloudflare Pages keeps", () => {
    assert.match(privacy, /rel="canonical" href="https:\/\/cascadiacollections.com\/privacy"/);
    assert.doesNotMatch(privacy, /privacy\.html/);
    assert.doesNotMatch(privacy, /location\.replace/);
    assert.match(privacy, /href="\/privacy" aria-current="page"/);
    assert.match(home, /href="\/privacy">Privacy/);
    assert.match(read("sitemap.xml"), /<loc>https:\/\/cascadiacollections.com\/privacy<\/loc>/);
  });
});

describe("SIR privacy policy", () => {
  const sir = read("sir-privacy.html");

  it("lives at the extensionless URL the iOS app links to", () => {
    // sir-ios Settings > Privacy Policy opens this URL; App Review checks it.
    assert.match(sir, /rel="canonical" href="https:\/\/cascadiacollections.com\/sir-privacy"/);
    assert.doesNotMatch(sir, /sir-privacy\.html/);
    assert.match(privacy, /href="\/sir-privacy"/);
    assert.match(read("package.json"), /parcel build [^"]*sir-privacy\.html/);
    assert.match(read("sitemap.xml"), /<loc>https:\/\/cascadiacollections.com\/sir-privacy<\/loc>/);
  });

  it("describes the app: no collection, settings on the device, the stream server", () => {
    assert.match(sir, /Last updated December 16, 2026/);
    assert.match(sir, /no analytics, no crash reporting, and no advertising/);
    assert.ok(sir.includes("the station's broadcast server at broadcast.shoutcheap.com."));
    assert.match(sir, /IP address/);
    assert.doesNotMatch(sir, /Radio Browser|iTunes/);
  });
});

const GA_ID = "G-9WN6VGT40V";
const GA_SRC = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
const PRODUCTION_HOSTS = ["cascadiacollections.com", "www.cascadiacollections.com"];

function analyticsBootstrap(html) {
  const head = between(html, "<head>", "</head>");
  const match = head.match(/<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/);
  assert.ok(match, "missing production-host GA bootstrap");
  return match[1];
}

function runBootstrap(source, hostname) {
  const created = [];
  const sandbox = {
    location: { hostname },
    document: {
      createElement(tag) {
        assert.equal(tag, "script");
        return { async: false, src: "" };
      },
      head: {
        appendChild(node) {
          created.push(node);
        },
      },
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return { created, dataLayer: sandbox.dataLayer, gtag: sandbox.gtag };
}

describe("Google Analytics tag", () => {
  const pages = ["index.html", "privacy.html", "sir-privacy.html", "404.html"].map((name) => ({
    name,
    html: read(name),
  }));

  it("uses the same production-host bootstrap on every page", () => {
    const bootstraps = pages.map(({ html }) => analyticsBootstrap(html));
    assert.equal(new Set(bootstraps).size, 1);
  });

  for (const { name, html } of pages) {
    it(`does not request gtag.js before the production-host check in ${name}`, () => {
      const head = between(html, "<head>", "</head>");
      assert.doesNotMatch(html, /<script\b[^>]*\ssrc=["']https:\/\/www\.googletagmanager\.com/);
      const guard = head.indexOf("if (!production) return;");
      const src = head.indexOf(GA_SRC);
      assert.notEqual(guard, -1);
      assert.notEqual(src, -1);
      assert.ok(guard < src);
      for (const host of PRODUCTION_HOSTS) {
        assert.ok(head.includes(`location.hostname === '${host}'`));
      }
      assert.ok(head.includes(`gtag('config', '${GA_ID}');`));
    });
  }

  const bootstrap = analyticsBootstrap(read("index.html"));

  for (const hostname of PRODUCTION_HOSTS) {
    it(`loads gtag.js on ${hostname}`, () => {
      const { created, dataLayer, gtag } = runBootstrap(bootstrap, hostname);
      assert.equal(created.length, 1);
      assert.equal(created[0].async, true);
      assert.equal(created[0].src, GA_SRC);
      assert.equal(typeof gtag, "function");
      assert.equal(dataLayer.length, 2);
      assert.equal(dataLayer[0][0], "js");
      assert.equal(typeof dataLayer[0][1].getTime, "function");
      assert.ok(Math.abs(dataLayer[0][1].getTime() - Date.now()) < 5000);
      assert.equal(dataLayer[1][0], "config");
      assert.equal(dataLayer[1][1], GA_ID);
    });
  }

  for (const hostname of [
    "localhost",
    "127.0.0.1",
    "cascadiacollections.pages.dev",
    "abc123.cascadiacollections.pages.dev",
    "preview.pages.dev",
    "notwww.cascadiacollections.com",
    "cascadiacollections.com.evil.example",
    "",
  ]) {
    it(`does not load or configure GA on ${hostname || "(empty hostname)"}`, () => {
      const { created, dataLayer, gtag } = runBootstrap(bootstrap, hostname);
      assert.deepEqual(created, []);
      assert.equal(dataLayer, undefined);
      assert.equal(gtag, undefined);
    });
  }
});

describe("404 page", () => {
  it("puts its content in a main landmark", () => {
    const body = between(read("404.html"), "<body>", "</body>");
    assert.match(body, /^\s*<main>[\s\S]*<h1>Page not found<\/h1>[\s\S]*<\/main>\s*$/);
  });
});

describe("homepage structured data", () => {
  it("parses the JSON-LD graph and keeps Salt Line on its own canonical page", () => {
    const block = between(home, '<script type="application/ld+json">', "</script>");
    const data = JSON.parse(block);
    assert.equal(data["@context"], "https://schema.org");
    const types = data["@graph"].map((node) => node["@type"]);
    assert.deepEqual(types, ["WebSite", "Organization", "VideoGame"]);
    const game = data["@graph"].find((node) => node["@type"] === "VideoGame");
    assert.equal(game.name, "Salt Line");
    assert.equal(game.url, "https://cascadiacollections.github.io/saltline/");
    for (const node of data["@graph"]) {
      assert.equal(new URL(node.url).protocol, "https:");
    }
  });
});

describe("ShoutKit spelling", () => {
  it("uses ShoutKit, including the Black Friday banner", () => {
    assert.match(home, /<title>Cascadia Collections: Salt Line, ShoutKit and more<\/title>/);
    assert.doesNotMatch(home, /Shoutkit/);
    assert.match(
      home,
      /Skip the checkout line\. ShoutKit for iPhone and Bauhaus are free, with no ads and no tracking\./,
    );
    assert.doesNotMatch(read("main.css"), /Shoutkit/);
    assert.match(read("site.webmanifest"), /ShoutKit/);
    assert.doesNotMatch(read("site.webmanifest"), /Shoutkit/);
  });
});
