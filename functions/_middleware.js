/* Cloudflare Pages password gate.
   Zero dependencies: Web Crypto (HMAC-SHA256) + Fetch Request/Response.
   SITE_PASSWORD is required. AUTH_SECRET is optional and falls back to a
   signing key derived from SITE_PASSWORD. SESSION_DAYS defaults to 30. */

const COOKIE = "ispg_auth";
const LOGIN_PATH = "/__auth/login";
const LOGOUT_PATH = "/__auth/logout";
const DEFAULT_DAYS = 30;
const te = new TextEncoder();

export async function onRequest(context) {
  const { request, env } = context;
  const password = env && env.SITE_PASSWORD != null ? String(env.SITE_PASSWORD) : "";
  if (!password) return unavailable();

  const url = new URL(request.url);
  const path = url.pathname;

  if (path === LOGIN_PATH && request.method === "POST") {
    return handleLogin(request, env, password);
  }
  if (path === LOGOUT_PATH && request.method === "POST") {
    return handleLogout();
  }

  if (await readSession(request, env, password)) {
    return context.next();
  }

  if (wantsHtml(request)) return loginPage(request, { status: 401 });
  return unauthorized();
}

/* Issue a signed token that expires at unix-seconds `exp`. Exported so
   scripts/test_auth.js can mint expired cookies without waiting 30 days. */
export async function issueSessionToken(env, exp) {
  const password = env && env.SITE_PASSWORD != null ? String(env.SITE_PASSWORD) : "";
  const payload = "v1." + String(exp);
  const sig = await hmacSign(await signingKey(env, password), payload);
  return payload + "." + sig;
}

function unavailable() {
  return new Response("Service unavailable", {
    status: 503,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function unauthorized() {
  return new Response("Unauthorized", {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}

function wantsHtml(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = request.headers.get("Accept") || "";
  return accept.toLowerCase().includes("text/html");
}

function sessionDays(env) {
  const n = Number(env && env.SESSION_DAYS);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DAYS;
  return n;
}

function cookieHeader(value, maxAge) {
  return COOKIE + "=" + value +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + String(maxAge);
}

async function handleLogin(request, env, password) {
  let form;
  try {
    form = await request.formData();
  } catch (e) {
    return loginPage(request, { status: 401, error: "Incorrect password. Try again.", next: "/" });
  }
  const given = form.get("password") != null ? String(form.get("password")) : "";
  const next = sanitizeNext(form.get("next") != null ? String(form.get("next")) : "/");

  if (!(await passwordMatches(given, password))) {
    return loginPage(request, {
      status: 401,
      error: "Incorrect password. Try again.",
      next: next
    });
  }

  const days = sessionDays(env);
  const maxAge = Math.round(days * 86400);
  const exp = Math.floor(Date.now() / 1000) + maxAge;
  const token = await issueSessionToken(env, exp);
  return new Response(null, {
    status: 303,
    headers: {
      Location: next,
      "Set-Cookie": cookieHeader(token, maxAge),
      "Cache-Control": "no-store"
    }
  });
}

function handleLogout() {
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/",
      "Set-Cookie": cookieHeader("", 0),
      "Cache-Control": "no-store"
    }
  });
}

async function readSession(request, env, password) {
  const token = readCookie(request.headers.get("Cookie") || "", COOKIE);
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const payload = parts[0] + "." + parts[1];
  const expected = await hmacSign(await signingKey(env, password), payload);
  return timingSafeEqualStr(parts[2], expected);
}

function readCookie(header, name) {
  const pieces = header.split(";");
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    const eq = piece.indexOf("=");
    if (eq === -1) continue;
    if (piece.slice(0, eq).trim() === name) return piece.slice(eq + 1).trim();
  }
  return "";
}

/* Allow only same-origin relative paths. Hash routes used by the gallery
   (`#/b/...`) are kept so a 303 Location can restore a deep link. */
function sanitizeNext(raw) {
  if (raw == null) return "/";
  let next = String(raw).trim();
  if (!next) return "/";
  if (/[\r\n\0]/.test(next)) return "/";

  let hash = "";
  const hashAt = next.indexOf("#");
  if (hashAt !== -1) {
    hash = next.slice(hashAt);
    next = next.slice(0, hashAt);
  }
  if (!next) next = "/";

  if (next.charAt(0) !== "/") return "/";
  if (next.charAt(1) === "/" || next.charAt(1) === "\\") return "/";
  if (next.indexOf("\\") !== -1) return "/";
  if (next.indexOf("://") !== -1) return "/";

  let parsed;
  try {
    parsed = new URL(next, "https://ispg.invalid");
  } catch (e) {
    return "/";
  }
  if (parsed.origin !== "https://ispg.invalid") return "/";
  if (parsed.username || parsed.password) return "/";

  let safeHash = "";
  if (hash) {
    if (hash.charAt(0) !== "#" || /[\r\n\0]/.test(hash) || hash.indexOf("://") !== -1) return "/";
    safeHash = hash;
  }
  return parsed.pathname + parsed.search + safeHash;
}

async function passwordMatches(given, expected) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  return timingSafeEqualBytes(a, b);
}

async function signingKey(env, password) {
  const secret = env && env.AUTH_SECRET ? String(env.AUTH_SECRET) : "";
  const material = secret || password;
  /* Derive a dedicated HMAC key so the cookie is never signed with the
     raw password, including the AUTH_SECRET-omitted fallback. */
  const derived = await sha256("ispg-auth-v1|" + material);
  return crypto.subtle.importKey(
    "raw",
    derived,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function hmacSign(key, payload) {
  const sig = await crypto.subtle.sign("HMAC", key, te.encode(payload));
  return base64url(new Uint8Array(sig));
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", te.encode(text));
  return new Uint8Array(buf);
}

function timingSafeEqualStr(a, b) {
  return timingSafeEqualBytes(te.encode(String(a)), te.encode(String(b)));
}

function timingSafeEqualBytes(a, b) {
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] || 0) ^ (b[i] || 0);
  }
  return diff === 0;
}

function base64url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function loginPage(request, opts) {
  const status = (opts && opts.status) || 401;
  const error = opts && opts.error ? String(opts.error) : "";
  const url = new URL(request.url);
  const next = sanitizeNext((opts && opts.next) || (url.pathname + url.search) || "/");
  const errorHtml = error
    ? '<p class="err" role="alert">' + escapeHtml(error) + "</p>"
    : "";

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="dark" />
    <meta name="theme-color" content="#090a09" />
    <meta name="robots" content="noindex, nofollow, noarchive, nosnippet" />
    <meta name="googlebot" content="noindex, nofollow, noarchive, nosnippet" />
    <title>Sign in · ISP Gallery</title>
    <style>
      :root { color-scheme: dark; }
      * { box-sizing: border-box; }
      html, body { margin: 0; min-height: 100%; background: #090a09; color: #eef2ee;
        font: 400 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
      body { display: flex; align-items: center; justify-content: center; padding: 24px; }
      main { width: 100%; max-width: 380px; background: #111311; border: 1px solid #222622;
        border-radius: 12px; padding: 28px 24px 24px; }
      .brand { display: flex; align-items: center; gap: 10px; margin: 0 0 18px; font-weight: 700; letter-spacing: -0.02em; }
      .brand svg { width: 32px; height: 32px; flex: none; }
      h1 { margin: 0 0 6px; font-size: 1.25rem; }
      p.lead { margin: 0 0 18px; color: #a9b1a9; font-size: 0.95rem; }
      label { display: block; font-size: 0.85rem; color: #a9b1a9; margin-bottom: 6px; }
      .row { display: flex; gap: 8px; }
      input[type="password"], input[type="text"] {
        flex: 1; width: 100%; min-width: 0; height: 44px; padding: 0 12px;
        border-radius: 8px; border: 1px solid #2f342f; background: #171a17; color: #eef2ee; font: inherit;
      }
      input:focus { outline: 2px solid #4fe34e; outline-offset: 2px; }
      button { font: inherit; cursor: pointer; border: 0; border-radius: 8px; height: 44px; }
      .toggle { padding: 0 12px; background: #1f231f; color: #eef2ee; border: 1px solid #2f342f; }
      .go { width: 100%; margin-top: 14px; background: #4fe34e; color: #04210a; font-weight: 700; }
      .err { margin: 0 0 14px; padding: 10px 12px; border-radius: 8px;
        background: rgba(248, 113, 113, 0.1); color: #f87171; border: 1px solid rgba(248, 113, 113, 0.32); }
    </style>
  </head>
  <body>
    <main>
      <p class="brand">
        <svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#4fe34e"/><circle cx="16" cy="16" r="7" fill="none" stroke="#04210a" stroke-width="2.4"/><circle cx="16" cy="16" r="2.4" fill="#04210a"/><path d="M16 4.5v4M16 23.5v4M4.5 16h4M23.5 16h4" stroke="#04210a" stroke-width="2.4" stroke-linecap="round"/></svg>
        <span>ISP Gallery</span>
      </p>
      <h1>Technician access</h1>
      <p class="lead">Enter the shared password to open the gallery.</p>
      ${errorHtml}
      <form method="post" action="/__auth/login" id="loginForm">
        <input type="hidden" name="next" id="next" value="${escapeHtml(next)}" />
        <label for="password">Password</label>
        <div class="row">
          <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
          <button type="button" class="toggle" id="toggle" aria-pressed="false" aria-controls="password">Show</button>
        </div>
        <button type="submit" class="go">Unlock</button>
      </form>
    </main>
    <script>
      (function () {
        var next = document.getElementById("next");
        var hash = location.hash || "";
        if (next) {
          var base = next.value || "/";
          if (hash && base.indexOf("#") === -1) next.value = base + hash;
        }
        var form = document.getElementById("loginForm");
        if (form) {
          form.addEventListener("submit", function () {
            if (!next) return;
            var h = location.hash || "";
            if (h && next.value.indexOf("#") === -1) next.value = (next.value || "/") + h;
          });
        }
        var input = document.getElementById("password");
        var toggle = document.getElementById("toggle");
        if (toggle && input) {
          toggle.addEventListener("click", function () {
            var show = input.type === "password";
            input.type = show ? "text" : "password";
            toggle.textContent = show ? "Hide" : "Show";
            toggle.setAttribute("aria-pressed", show ? "true" : "false");
          });
        }
      })();
    </script>
  </body>
</html>`;

  return new Response(request.method === "HEAD" ? null : html, {
    status: status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow"
    }
  });
}
