#!/usr/bin/env node
/* Auth gate tests for Cloudflare Pages middleware (functions/_middleware.js).
   Zero dependencies: uses Node's built-in Web Crypto, Request, and Response.
   Run: node scripts/test_auth.js */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");

const root = path.join(__dirname, "..");
const middlewarePath = path.join(root, "functions/_middleware.js");

const PASSWORD = "tech-shared-secret";
const AUTH_SECRET = "independent-signing-key";
const HTML_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

let fail = 0;
function report(ok, name, detail) {
  console.log((ok ? "PASS" : "FAIL") + "  " + name + (detail ? " -> " + detail : ""));
  if (!ok) fail++;
}

function env(extra) {
  return Object.assign({ SITE_PASSWORD: PASSWORD }, extra || {});
}

function makeContext(request, vars, nextImpl) {
  let nextCalls = 0;
  return {
    request,
    env: vars,
    next: async function () {
      nextCalls++;
      if (nextImpl) return nextImpl(request);
      return new Response("ASSET:" + new URL(request.url).pathname, {
        status: 200,
        headers: { "content-type": "application/octet-stream", "cache-control": "public" }
      });
    },
    nextCalls: function () { return nextCalls; }
  };
}

async function invoke(onRequest, opts) {
  const headers = new Headers(opts.headers || {});
  if (opts.cookie) headers.set("Cookie", opts.cookie);
  if (opts.accept) headers.set("Accept", opts.accept);
  const init = { method: opts.method || "GET", headers };
  if (opts.body != null) {
    init.body = opts.body;
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/x-www-form-urlencoded");
    }
  }
  const request = new Request(opts.url || "https://gallery.example/", init);
  const ctx = makeContext(request, opts.env, opts.nextImpl);
  const response = await onRequest(ctx);
  return { response, ctx };
}

function cookieFrom(response) {
  const raw = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("Set-Cookie")].filter(Boolean);
  return raw.join("\n");
}

function cookieValue(setCookie) {
  const m = /(?:^|\n)ispg_auth=([^;\n]*)/.exec(setCookie);
  return m ? m[1] : "";
}

function cookieHeader(setCookie) {
  const v = cookieValue(setCookie);
  return v ? "ispg_auth=" + v : "";
}

function hasFlag(setCookie, flag) {
  return new RegExp("(?:^|;\\s*)" + flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:;|$)", "i").test(setCookie.split("\n")[0] || setCookie);
}

async function login(onRequest, password, nextPath, vars) {
  const body = new URLSearchParams({ password: password, next: nextPath == null ? "/" : nextPath });
  return invoke(onRequest, {
    url: "https://gallery.example/__auth/login",
    method: "POST",
    body: body.toString(),
    env: vars || env()
  });
}

(async function () {
  if (!fs.existsSync(middlewarePath)) {
    console.error("FAIL  functions/_middleware.js is missing");
    process.exit(1);
  }

  const mod = await import(pathToFileURL(middlewarePath).href);
  const onRequest = mod.onRequest;
  if (typeof onRequest !== "function") {
    console.error("FAIL  functions/_middleware.js must export onRequest");
    process.exit(1);
  }

  /* ----- fail closed ----- */
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      env: {}
    });
    report(response.status === 503, "missing SITE_PASSWORD returns 503", String(response.status));
    report((response.headers.get("Cache-Control") || "").includes("no-store"), "503 is Cache-Control: no-store");
    report(ctx.nextCalls() === 0, "missing SITE_PASSWORD never serves assets");
  }
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/data/index.json",
      env: { SITE_PASSWORD: "" }
    });
    report(response.status === 503, "empty SITE_PASSWORD returns 503", String(response.status));
    report(ctx.nextCalls() === 0, "empty SITE_PASSWORD blocks JSON");
  }
  {
    const { response } = await invoke(onRequest, {
      url: "https://gallery.example/__auth/login",
      method: "POST",
      body: "password=" + encodeURIComponent(PASSWORD),
      env: {}
    });
    report(response.status === 503, "login also fails closed without SITE_PASSWORD", String(response.status));
  }

  /* ----- unauthenticated HTML ----- */
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      env: env()
    });
    const html = await response.text();
    report(response.status === 401, "unauthenticated HTML GET is 401", String(response.status));
    report((response.headers.get("Cache-Control") || "").includes("no-store"), "login page is Cache-Control: no-store");
    report((response.headers.get("X-Robots-Tag") || "") === "noindex, nofollow", "login page X-Robots-Tag");
    report(/noindex/i.test(html), "login page has noindex meta");
    report(html.includes("#090a09"), "login page uses dark background #090a09");
    report(html.includes("#4fe34e"), "login page uses accent #4fe34e");
    report(/<svg[\s>]/i.test(html), "login page has inline SVG logo");
    report(/type=["']password["']/.test(html), "login page has password input");
    report(/show|hide/i.test(html), "login page has show/hide toggle");
    report(html.includes("location.hash"), "login JS preserves location.hash");
    report(ctx.nextCalls() === 0, "unauthenticated HTML does not serve index.html");
    report(!html.includes("ASSET:"), "login page is not the gallery shell");
  }
  {
    const { response } = await invoke(onRequest, {
      url: "https://gallery.example/index.html",
      method: "HEAD",
      accept: HTML_ACCEPT,
      env: env()
    });
    report(response.status === 401, "unauthenticated HTML HEAD is 401", String(response.status));
    report((response.headers.get("Cache-Control") || "").includes("no-store"), "HTML HEAD is no-store");
  }

  /* ----- unauthenticated non-HTML assets ----- */
  const blocked = [
    "/data/index.json",
    "/data/samsung.json",
    "/photos/thumb/1.webp",
    "/photos/mid/1.webp",
    "/js/app.js",
    "/styles.css",
    "/sw.js",
    "/manifest.webmanifest"
  ];
  for (const p of blocked) {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example" + p,
      accept: "*/*",
      env: env()
    });
    const body = await response.text();
    report(response.status === 401, "unauthenticated " + p + " is 401", String(response.status));
    report((response.headers.get("Cache-Control") || "").includes("no-store"), p + " 401 is no-store");
    report(ctx.nextCalls() === 0, p + " is not served without auth");
    report(!/<form[\s>]/i.test(body), p + " 401 is not the login page");
  }

  /* ----- login failure / success ----- */
  {
    const { response } = await login(onRequest, "wrong-password", "/");
    const html = await response.text();
    report(response.status === 401, "wrong password returns 401", String(response.status));
    report(/incorrect|wrong|invalid/i.test(html), "wrong password shows a clear error");
    report(/type=["']password["']/.test(html), "wrong password re-renders the login form");
    report(!cookieValue(cookieFrom(response)), "wrong password does not set ispg_auth");
  }
  let sessionCookie = "";
  {
    const { response } = await login(onRequest, PASSWORD, "/");
    const setCookie = cookieFrom(response);
    sessionCookie = cookieHeader(setCookie);
    report(response.status === 303, "correct password returns 303", String(response.status));
    report((response.headers.get("Location") || "") === "/", "successful login redirects to /", response.headers.get("Location"));
    report(!!cookieValue(setCookie), "successful login sets ispg_auth");
    report(hasFlag(setCookie, "HttpOnly"), "cookie is HttpOnly");
    report(hasFlag(setCookie, "Secure"), "cookie is Secure");
    report(/SameSite=Lax/i.test(setCookie), "cookie is SameSite=Lax");
    report(/Path=\//i.test(setCookie), "cookie is Path=/");
    report(/Max-Age=2592000/.test(setCookie), "cookie Max-Age defaults to 30 days", setCookie);
  }
  {
    const { response } = await login(onRequest, PASSWORD, "/", env({ SESSION_DAYS: "7" }));
    report(/Max-Age=604800/.test(cookieFrom(response)), "SESSION_DAYS=7 sets Max-Age=604800", cookieFrom(response));
  }

  /* ----- authenticated access ----- */
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/data/index.json",
      cookie: sessionCookie,
      env: env()
    });
    const body = await response.text();
    report(response.status === 200 && ctx.nextCalls() === 1, "valid cookie unlocks JSON");
    report(body === "ASSET:/data/index.json", "authenticated request reaches the asset");
  }
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/photos/thumb/1.webp",
      cookie: sessionCookie,
      env: env()
    });
    report(response.status === 200 && ctx.nextCalls() === 1, "valid cookie unlocks photos");
  }
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      cookie: sessionCookie,
      env: env()
    });
    report(response.status === 200 && ctx.nextCalls() === 1, "valid cookie unlocks HTML shell");
  }

  /* ----- AUTH_SECRET fallback and isolation ----- */
  {
    const { response } = await login(onRequest, PASSWORD, "/", env());
    const cookie = cookieHeader(cookieFrom(response));
    const unlocked = await invoke(onRequest, {
      url: "https://gallery.example/sw.js",
      cookie,
      env: env()
    });
    report(unlocked.response.status === 200, "AUTH_SECRET omitted still signs a valid session");
  }
  {
    const signed = await login(onRequest, PASSWORD, "/", env({ AUTH_SECRET }));
    const cookie = cookieHeader(cookieFrom(signed.response));
    const withSecret = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      cookie,
      env: env({ AUTH_SECRET })
    });
    const withoutSecret = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      cookie,
      env: env()
    });
    report(withSecret.response.status === 200, "AUTH_SECRET session verifies with the same secret");
    report(withoutSecret.response.status === 401, "AUTH_SECRET session is rejected when verifying with SITE_PASSWORD only");
  }

  /* ----- tampering / expiry ----- */
  {
    const token = cookieValue("ispg_auth=" + sessionCookie.slice("ispg_auth=".length));
    const parts = token.split(".");
    report(parts.length >= 2, "session token has payload and signature", token);
    const tamperedSig = sessionCookie.slice(0, -2) + (sessionCookie.slice(-2) === "aa" ? "bb" : "aa");
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/data/search.json",
      cookie: tamperedSig,
      env: env()
    });
    report(response.status === 401 && ctx.nextCalls() === 0, "tampered HMAC is rejected");
  }
  {
    const flipped = sessionCookie.replace(/ispg_auth=/, "ispg_auth=x");
    const { response } = await invoke(onRequest, {
      url: "https://gallery.example/",
      accept: HTML_ACCEPT,
      cookie: flipped,
      env: env()
    });
    report(response.status === 401, "tampered payload is rejected");
  }
  if (typeof mod.issueSessionToken === "function") {
    const expired = await mod.issueSessionToken(env(), Math.floor(Date.now() / 1000) - 30);
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/data/index.json",
      cookie: "ispg_auth=" + expired,
      env: env()
    });
    report(response.status === 401 && ctx.nextCalls() === 0, "expired session token is rejected");

    const future = await mod.issueSessionToken(env(), Math.floor(Date.now() / 1000) + 3600);
    const ok = await invoke(onRequest, {
      url: "https://gallery.example/data/index.json",
      cookie: "ispg_auth=" + future,
      env: env()
    });
    report(ok.response.status === 200, "unexpired issued token is accepted");
  } else {
    report(false, "middleware exports issueSessionToken for expiry tests");
  }

  /* ----- open redirect protection ----- */
  const badNext = [
    "https://evil.example/phish",
    "//evil.example/phish",
    "/\\evil.example",
    "\\\\evil.example",
    "http://gallery.example/",
    " /\\evil"
  ];
  for (const n of badNext) {
    const { response } = await login(onRequest, PASSWORD, n);
    const loc = response.headers.get("Location") || "";
    report(response.status === 303 && loc === "/", "rejects open redirect next=" + JSON.stringify(n), loc);
  }
  {
    const { response } = await login(onRequest, PASSWORD, "/index.html?x=1");
    report((response.headers.get("Location") || "") === "/index.html?x=1", "allows relative next path", response.headers.get("Location"));
  }
  {
    const { response } = await login(onRequest, PASSWORD, "/#/b/samsung/galaxy-a/galaxy-a12");
    const loc = response.headers.get("Location") || "";
    report(loc === "/#/b/samsung/galaxy-a/galaxy-a12", "preserves hash deep link on next", loc);
  }
  {
    const { response } = await login(onRequest, PASSWORD, "");
    report((response.headers.get("Location") || "") === "/", "empty next defaults to /");
  }

  /* ----- logout ----- */
  {
    const { response } = await invoke(onRequest, {
      url: "https://gallery.example/__auth/logout",
      method: "POST",
      cookie: sessionCookie,
      env: env()
    });
    const setCookie = cookieFrom(response);
    report(response.status === 303, "logout returns 303", String(response.status));
    report((response.headers.get("Location") || "") === "/", "logout redirects to /");
    report(/ispg_auth=/.test(setCookie) && /Max-Age=0/.test(setCookie), "logout clears cookie with Max-Age=0", setCookie);
    report(hasFlag(setCookie, "HttpOnly") && hasFlag(setCookie, "Secure"), "logout cookie keeps security flags");
  }
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/data/index.json",
      env: env()
    });
    report(response.status === 401 && ctx.nextCalls() === 0, "after logout, requests without cookie stay blocked");
  }

  /* ----- login/logout routes themselves ----- */
  {
    const { response, ctx } = await invoke(onRequest, {
      url: "https://gallery.example/__auth/logout",
      method: "POST",
      env: env()
    });
    report(response.status === 303 && ctx.nextCalls() === 0, "logout works without a prior session");
  }

  if (fail) {
    console.error("\n" + fail + " failure(s)");
    process.exit(1);
  }
  console.log("\nAll auth tests passed");
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
