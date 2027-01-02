/**
 * Private web dashboard for ChartBridge MCP.
 *
 * Self-contained HTML/CSS/SVG/JS (zero external URLs, zero CDN, zero telemetry).
 * Warm editorial health palette (Alabaster Linen light mode + Volcanic Charcoal dark mode,
 * zero SaaS blue/navy), on-demand live refresh, and a built-in plain-English Tutorial.
 */

export interface LoginRenderOptions {
  googleSignInEnabled?: boolean;
  tokenLoginEnabled?: boolean;
  accountLoginEnabled?: boolean;
}

export interface DashboardRenderOptions {
  showSignOut?: boolean;
  apiBase?: string;
  demoBanner?: boolean;
}

/**
 * Original 128x128 layered SVG mascot: Marlow, the ChartBridge river otter.
 * Warm chestnut fur (#986B50), cream muzzle/chest (#F7F4EF), attentive dark eyes,
 * and a ChartBridge sage scarf (#1F7A5C) embroidered with a bridge arch.
 */
const MARLOW_OTTER_SVG = `<svg class="marlow-svg" viewBox="0 0 128 128" role="img" aria-hidden="true">
  <circle cx="64" cy="64" r="60" fill="#F2EDE5" stroke="#D4CAB9" stroke-width="2.5"/>
  <g class="marlow-character">
    <!-- Ears -->
    <circle cx="31" cy="39" r="11" fill="#7C543D"/>
    <circle cx="31" cy="40" r="6" fill="#C9A489"/>
    <circle cx="97" cy="39" r="11" fill="#7C543D"/>
    <circle cx="97" cy="40" r="6" fill="#C9A489"/>
    <!-- Shoulders & chest -->
    <path d="M26 116 C28 88, 44 80, 64 80 C84 80, 100 88, 102 116 Z" fill="#8C5F46"/>
    <ellipse cx="64" cy="105" rx="22" ry="15" fill="#F7F4EF"/>
    <!-- Head -->
    <rect x="27" y="28" width="74" height="62" rx="34" fill="#986B50"/>
    <!-- Forehead subtle tuft -->
    <path d="M56 28 Q64 21 72 28" fill="none" stroke="#7C543D" stroke-width="3" stroke-linecap="round"/>
    <!-- Cream cheeks & muzzle -->
    <ellipse cx="64" cy="66" rx="24" ry="17" fill="#F7F4EF"/>
    <circle cx="54" cy="66" r="10" fill="#F7F4EF"/>
    <circle cx="74" cy="66" r="10" fill="#F7F4EF"/>
    <!-- Relaxed brows -->
    <path d="M42 45 Q47 42 52 45" fill="none" stroke="#4A3224" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M76 45 Q81 42 86 45" fill="none" stroke="#4A3224" stroke-width="2.4" stroke-linecap="round"/>
    <!-- Eyes (with periodic CSS blink) -->
    <g class="marlow-eyes">
      <circle cx="47" cy="52" r="4.6" fill="#231B16"/>
      <circle cx="45.6" cy="50.5" r="1.5" fill="#F7F4EF"/>
      <circle cx="81" cy="52" r="4.6" fill="#231B16"/>
      <circle cx="79.6" cy="50.5" r="1.5" fill="#F7F4EF"/>
    </g>
    <!-- Nose & gentle smile -->
    <path d="M58 61 Q64 58 70 61 Q68 67 64 68 Q60 67 58 61 Z" fill="#33261E"/>
    <path d="M64 68 L64 72" stroke="#4A3224" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M56 72 Q60 76 64 72 Q68 76 72 72" fill="none" stroke="#4A3224" stroke-width="2.2" stroke-linecap="round"/>
    <!-- Whiskers -->
    <line x1="31" y1="64" x2="43" y2="66" stroke="#7C543D" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="30" y1="70" x2="43" y2="70" stroke="#7C543D" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="85" y1="66" x2="97" y2="64" stroke="#7C543D" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="85" y1="70" x2="98" y2="70" stroke="#7C543D" stroke-width="1.8" stroke-linecap="round"/>
    <!-- Signature ChartBridge Sage Scarf with embroidered bridge arch -->
    <path d="M33 84 Q64 95 95 84 L92 98 Q64 108 36 98 Z" fill="#1F7A5C"/>
    <path d="M74 95 L83 117 L70 115 L67 98 Z" fill="#165A43"/>
    <path d="M50 96 Q64 87 78 96" fill="none" stroke="#F7F4EF" stroke-width="2.1" stroke-linecap="round"/>
    <line x1="57" y1="92" x2="57" y2="98" stroke="#F7F4EF" stroke-width="1.6" stroke-linecap="round"/>
    <line x1="64" y1="90" x2="64" y2="98" stroke="#F7F4EF" stroke-width="1.6" stroke-linecap="round"/>
    <line x1="71" y1="92" x2="71" y2="98" stroke="#F7F4EF" stroke-width="1.6" stroke-linecap="round"/>
  </g>
</svg>`;

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

export function renderLoginHtml(opts: LoginRenderOptions = {}): string {
  const googleEnabled = Boolean(opts.googleSignInEnabled);
  const accountEnabled = Boolean(opts.accountLoginEnabled);
  const tokenEnabled = opts.tokenLoginEnabled ?? true;

  const googleBtnHtml = googleEnabled
    ? `<a class="google-btn" href="/auth/google">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
          <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
        </svg>
        Sign in with Google
      </a>`
    : "";

  const accountFormHtml = accountEnabled
    ? `${googleEnabled ? '<div class="divider"><span>or sign in with ChartBridge login</span></div>' : ""}
      <form id="account-login-form" class="account-form" action="/api/login" method="POST">
        <label class="sr-only" for="login-username">Username</label>
        <input type="text" id="login-username" name="username" placeholder="Username (master or individual)" autocomplete="username" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" required />
        <label class="sr-only" for="login-password">Password</label>
        <input type="password" id="login-password" name="password" placeholder="Password" autocomplete="current-password" enterkeyhint="done" required />
        <button type="submit">Sign In</button>
        <div class="err" id="account-err" role="alert" aria-live="polite"></div>
      </form>`
    : "";

  const tokenFormInner = `<form id="login-form" action="/api/login" method="POST">
      <label class="sr-only" for="token">Private access token</label>
      <input type="password" id="token" name="token" placeholder="Paste access token" autocomplete="current-password" enterkeyhint="done" required />
      <button type="submit">Unlock Health Hub</button>
      <div class="err" id="err" role="alert" aria-live="polite"></div>
    </form>`;

  const tokenSectionHtml = tokenEnabled
    ? googleEnabled || accountEnabled
      ? `<details class="token-fallback">
          <summary>Or unlock with private access token</summary>
          <div class="token-fallback-body">${tokenFormInner}</div>
        </details>`
      : tokenFormInner
    : "";

  const subtitle = googleEnabled || accountEnabled
    ? "Sign in with an authorized Master account (all household profiles) or an individual profile-limited login."
    : "Enter your private access token to unlock your encrypted Google Health &amp; LiveWell dashboard.";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/png" href="/icon.png" />
<title>ChartBridge — Unlock Your Health Hub</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  .sr-only { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; border: 0; white-space: nowrap; }
  body {
    margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 20px;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    color: #1c1917;
    background:
      radial-gradient(640px circle at 12% 15%, rgba(27, 107, 80, 0.10), transparent 60%),
      radial-gradient(560px circle at 88% 85%, rgba(185, 43, 43, 0.08), transparent 60%),
      #f7f4ef;
  }
  .card {
    width: 100%; max-width: 420px; padding: 34px 30px; border-radius: 22px;
    background: #ffffff;
    border: 1px solid #e7e0d6;
    box-shadow: 0 20px 50px rgba(28, 25, 23, 0.08);
  }
  .logo {
    width: 48px; height: 48px; border-radius: 13px; margin-bottom: 16px;
    overflow: hidden; border: 1px solid #e7e0d6;
  }
  .logo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  h1 { margin: 0 0 6px; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; color: #1c1917; text-wrap: balance; }
  p { margin: 0 0 22px; font-size: 13.5px; color: #4a443e; line-height: 1.5; }
  .google-btn {
    width: 100%; padding: 12px 16px; border-radius: 12px; border: 1px solid #d6cec2;
    background: #ffffff; color: #1c1917; text-decoration: none;
    font-weight: 700; font-size: 14px; display: inline-flex; align-items: center; justify-content: center; gap: 10px;
    transition: background 0.15s, border-color 0.15s, transform 0.1s;
    box-shadow: 0 2px 6px rgba(28, 25, 23, 0.05);
  }
  .google-btn:hover { background: #faf8f5; border-color: #1b6b50; }
  .google-btn:active { transform: scale(0.99); }
  .divider {
    display: flex; align-items: center; gap: 10px; margin: 18px 0 14px;
    color: #524c45; font-size: 12px; font-weight: 600;
  }
  .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: #ece5db; }
  .token-fallback { margin-top: 18px; border-top: 1px solid #ece5db; padding-top: 14px; }
  .token-fallback summary {
    cursor: pointer; font-size: 12.5px; color: #4a443e; font-weight: 600; list-style: none; text-align: center;
  }
  .token-fallback summary::-webkit-details-marker { display: none; }
  .token-fallback summary:hover { color: #1b6b50; }
  .token-fallback-body { margin-top: 14px; }
  input {
    width: 100%; padding: 12px 14px; border-radius: 12px; font-size: 16px;
    border: 1px solid #bfb5a6; background: #faf8f5; color: #1c1917;
    margin-bottom: 12px; outline: none; transition: border-color 0.2s, box-shadow 0.2s;
  }
  input:focus-visible { border-color: #1b6b50; box-shadow: 0 0 0 3px rgba(27, 107, 80, 0.18); }
  button {
    width: 100%; min-height: 48px; padding: 12px 16px; border-radius: 12px; border: none; cursor: pointer;
    background: #1b6b50; color: #ffffff;
    font-weight: 700; font-size: 14px; transition: background 0.15s, transform 0.1s;
  }
  button:hover { background: #155640; }
  button:active { transform: scale(0.99); }
  .err { color: #b92b2b; font-size: 13px; font-weight: 600; margin-top: 10px; min-height: 16px; }
  .legal { margin-top: 14px; display: flex; justify-content: center; gap: 14px; font-size: 12px; color: #4a443e; }
  .legal a { color: #1b6b50; text-decoration: none; font-weight: 600; }
  .legal a:hover { text-decoration: underline; }
</style>
</head>
<body>
  <main class="card">
    <div class="logo">
      <img src="/icon.png" alt="ChartBridge" width="48" height="48" />
    </div>
    <h1>ChartBridge</h1>
    <p>${subtitle}</p>
    ${googleBtnHtml}
    ${accountFormHtml}
    ${tokenSectionHtml}
    <div class="legal">
      <a href="/privacy">Privacy Policy</a>
      <span>&middot;</span>
      <a href="/terms">Terms of Use</a>
    </div>
  </main>
<script>
const accountForm = document.getElementById("account-login-form");
if (accountForm) {
  accountForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = document.getElementById("account-err");
    err.textContent = "";
    const username = document.getElementById("login-username").value.trim();
    const password = document.getElementById("login-password").value;
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (res.ok) {
      location.reload();
    } else {
      const data = await res.json().catch(() => ({}));
      err.textContent = data.error || "Invalid username or password.";
    }
  });
}
const loginForm = document.getElementById("login-form");
if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = document.getElementById("err");
    err.textContent = "";
    const token = document.getElementById("token").value.trim();
    const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    if (res.ok) { location.reload(); } else { err.textContent = "Invalid access token. Please try again."; }
  });
}
</script>
</body>
</html>`;
}

export function renderAuthErrorHtml(message: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/png" href="/icon.png" />
<title>Sign-In Not Permitted — ChartBridge</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 20px;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    color: #1c1917; background: #f7f4ef;
  }
  .card {
    width: 100%; max-width: 420px; padding: 32px 28px; border-radius: 22px;
    background: #ffffff; border: 1px solid #e7e0d6; box-shadow: 0 20px 50px rgba(28, 25, 23, 0.08);
  }
  h1 { margin: 0 0 10px; font-size: 20px; font-weight: 700; color: #b92b2b; text-wrap: balance; }
  p { margin: 0 0 20px; font-size: 14px; color: #4a443e; line-height: 1.5; }
  a.btn {
    display: inline-block; padding: 10px 16px; border-radius: 12px; background: #1b6b50;
    color: #ffffff; text-decoration: none; font-weight: 700; font-size: 13.5px;
  }
  a.btn:hover { background: #19644b; }
</style>
</head>
<body>
  <main class="card">
    <h1>Sign-In Unavailable</h1>
    <p>${escapeHtml(message)}</p>
    <a class="btn" href="/">Back to Sign In</a>
  </main>
</body>
</html>`;
}

export function renderDashboardHtml(mcpEndpointUrl: string, opts: DashboardRenderOptions = {}): string {
  const safeEndpoint = mcpEndpointUrl.replace(/[<>&"']/g, "");
  const safeApiBase = (opts.apiBase ?? "/api").replace(/[^a-zA-Z0-9/_-]/g, "");
  const signOutBtnHtml = opts.showSignOut
    ? '<button id="btn-logout" title="Sign out of this browser">Sign Out</button>'
    : "";
  const demoBannerHtml = opts.demoBanner
    ? '<div class="banner" id="demo-sandbox-banner"><strong>Interactive Synthetic Demo Sandbox:</strong> Showing fictional sample records for 3 demo family profiles (zero real patient data). Click <strong>Ask Marlow</strong> in the bottom-right corner to test the health guide · <a href="/privacy" style="color:var(--sage);font-weight:600">Privacy &amp; Data Policy</a></div>'
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/png" href="/icon.png" />
<title>ChartBridge — Personal Health &amp; AI Hub</title>
<style>
  :root {
    color-scheme: light;
    --bg: #f7f4ef;
    --bg-accent-1: rgba(27, 107, 80, 0.08);
    --bg-accent-2: rgba(185, 43, 43, 0.06);
    --surface: #ffffff;
    --surface-2: #f2ede5;
    --header-bg: rgba(255, 255, 255, 0.90);
    --border: #e6dfd4;
    --border-strong: #c8bdb0;
    --text: #1c1917;
    --muted: #4a443e;
    --subtle: #59524b;
    --sage: #1b6b50;
    --sage-fill: #1b6b50;
    --sage-soft: rgba(27, 107, 80, 0.11);
    --coral: #b92b2b;
    --coral-fill: #b92b2b;
    --coral-soft: rgba(185, 43, 43, 0.10);
    --amber: #92400e;
    --amber-soft: rgba(146, 64, 14, 0.12);
    --moss: #365314;
    --plum: #6d4cb3;
    --jade: #0f766e;
    --ring-track: #ebe4d9;
    --shadow: 0 8px 28px rgba(28, 25, 23, 0.06);
    --code-bg: #221f1c;
    --code-text: #f3ede4;
    --radius: 18px;
  }
  [data-theme="dark"] {
    color-scheme: dark;
    --bg: #141210;
    --bg-accent-1: rgba(76, 195, 150, 0.10);
    --bg-accent-2: rgba(255, 133, 133, 0.08);
    --surface: #1e1b18;
    --surface-2: #282420;
    --header-bg: rgba(26, 23, 20, 0.88);
    --border: #332d27;
    --border-strong: #574e45;
    --text: #f5f0e8;
    --muted: #d1c9bd;
    --subtle: #b5aca0;
    --sage: #4cc396;
    --sage-fill: #1b6b50;
    --sage-soft: rgba(76, 195, 150, 0.16);
    --coral: #ff8585;
    --coral-fill: #b92b2b;
    --coral-soft: rgba(255, 133, 133, 0.14);
    --amber: #fbbf24;
    --amber-soft: rgba(251, 191, 36, 0.15);
    --moss: #a3e635;
    --plum: #c4b5fd;
    --jade: #2dd4bf;
    --ring-track: #332d27;
    --shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
    --code-bg: #110f0d;
    --code-text: #e8e0d5;
  }
  html {
    scroll-padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px));
  }
  * { box-sizing: border-box; }
  h1, h2, h3 { text-wrap: balance; }
  body {
    margin: 0; min-height: 100vh; min-height: 100dvh; color: var(--text); line-height: 1.5;
    overflow-wrap: break-word;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    background:
      radial-gradient(880px circle at 6% 0%, var(--bg-accent-1), transparent 55%),
      radial-gradient(740px circle at 95% 10%, var(--bg-accent-2), transparent 55%),
      var(--bg);
    transition: background-color 0.2s, color 0.2s;
  }
  .num { font-variant-numeric: tabular-nums; }
  .wrap { max-width: 1200px; margin: 0 auto; padding: 20px 20px calc(120px + env(safe-area-inset-bottom, 0px)); }

  /* Sticky warm header */
  header {
    position: sticky; top: 12px; z-index: 20;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    padding: 13px 18px; border-radius: 20px; margin-bottom: 20px;
    background: var(--header-bg); backdrop-filter: blur(18px);
    border: 1px solid var(--border); box-shadow: var(--shadow);
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-icon {
    width: 40px; height: 40px; border-radius: 12px; flex-shrink: 0;
    overflow: hidden; border: 1px solid var(--border);
  }
  .brand-icon img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .brand p { margin: 1px 0 0; color: var(--muted); font-size: 12px; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px;
    border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border);
    font-size: 11.5px; color: var(--muted); font-weight: 500;
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--subtle); }
  .dot.ok { background: var(--sage); }
  button {
    cursor: pointer; border: 1px solid var(--border); background: var(--surface);
    color: var(--text); border-radius: 11px; padding: 8px 14px; font-size: 12.5px; font-weight: 600;
    transition: border-color 0.15s, background 0.15s, transform 0.1s;
    display: inline-flex; align-items: center; gap: 6px;
  }
  button:hover { border-color: var(--sage); background: var(--surface-2); }
  button:active { transform: scale(0.98); }
  button.primary {
    background: var(--sage-fill); border-color: var(--sage-fill); color: #ffffff;
  }
  button.primary:hover { filter: brightness(1.08); background: var(--sage-fill); }
  button:disabled { opacity: 0.55; cursor: wait; }
  .toast { font-size: 12px; color: var(--sage); font-weight: 600; }
  .profile-switcher {
    display: inline-flex; align-items: center; gap: 3px; padding: 3px;
    border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border);
  }
  .profile-btn {
    padding: 5px 11px; border-radius: 999px; border: 1px solid transparent;
    background: transparent; color: var(--muted); font-size: 12px; font-weight: 600;
  }
  .profile-btn:hover { color: var(--text); background: var(--surface); border-color: transparent; }
  .profile-btn.active {
    background: var(--sage-fill); color: #ffffff; border-color: var(--sage-fill);
  }
  .profile-btn.active:hover { background: var(--sage-fill); color: #ffffff; }

  /* Segmented navigation */
  .tabs {
    display: inline-flex; flex-wrap: wrap; gap: 6px; padding: 5px; border-radius: 15px;
    background: var(--surface-2); border: 1px solid var(--border); margin-bottom: 22px;
  }
  .tab {
    padding: 8px 15px; border-radius: 11px; border: 1px solid transparent;
    background: transparent; color: var(--muted); font-weight: 600; font-size: 13px;
  }
  .tab:hover { color: var(--text); background: var(--surface); border-color: transparent; }
  .tab.active {
    background: var(--surface); border-color: var(--border); color: var(--text);
    box-shadow: 0 3px 10px rgba(28, 25, 23, 0.08);
  }

  /* Live Today Cockpit */
  .live-header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 14px;
  }
  .live-title-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .live-title-group h2 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .live-badge {
    display: inline-flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 600;
    color: var(--sage); background: var(--sage-soft); border: 1px solid rgba(31, 122, 92, 0.25);
    padding: 4px 11px; border-radius: 999px;
  }
  .pulse {
    width: 8px; height: 8px; border-radius: 50%; background: var(--coral);
    animation: cb-pulse 1.8s infinite ease-in-out;
  }
  @keyframes cb-pulse {
    0%, 100% { transform: scale(0.88); opacity: 0.7; }
    50% { transform: scale(1.25); opacity: 1; }
  }
  @keyframes cb-beat {
    0%, 100% { transform: scale(1); }
    14% { transform: scale(1.16); }
    28% { transform: scale(1); }
    42% { transform: scale(1.1); }
    70% { transform: scale(1); }
  }
  .heart-beat { animation: cb-beat 1.8s infinite ease-in-out; transform-origin: center; }

  .hero-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 16px; margin-bottom: 16px;
  }
  .hero-card {
    position: relative; overflow: hidden; border-radius: 22px; padding: 22px;
    background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow);
  }
  .hero-card.hr-accent { border-top: 3px solid var(--coral); }
  .hero-card.steps-accent { border-top: 3px solid var(--sage); }
  .hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; }
  .eyebrow {
    display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 700;
    text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted);
  }
  .hero-val {
    font-size: 46px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; margin-top: 8px;
  }
  .hero-val span { font-size: 16px; font-weight: 600; color: var(--muted); margin-left: 5px; }
  .hero-sub { font-size: 12.5px; color: var(--muted); margin-top: 6px; }
  .stat-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
  .stat-pill {
    font-size: 11.5px; font-weight: 600; padding: 3px 9px; border-radius: 8px;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
  }
  .live-chart { width: 100%; height: 84px; margin-top: 14px; display: block; }
  .axis-row {
    display: flex; justify-content: space-between; font-size: 10.5px; color: var(--subtle); margin-top: 4px;
  }
  .ring-legend { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; font-size: 11.5px; color: var(--muted); }
  .ring-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; }

  /* Mini stat tiles */
  .mini-row {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); gap: 12px; margin-bottom: 28px;
  }
  .mini-card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 14px 16px;
    box-shadow: var(--shadow); transition: border-color 0.2s, transform 0.15s;
  }
  .mini-card:hover { border-color: var(--border-strong); transform: translateY(-1px); }
  .mini-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .mini-label { font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
  .mini-val { font-size: 23px; font-weight: 800; margin-top: 6px; letter-spacing: -0.02em; }
  .mini-val span { font-size: 12px; color: var(--muted); font-weight: 600; margin-left: 3px; }

  /* Historical trends */
  .section-bar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; margin-bottom: 14px;
  }
  .section-bar h2 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .range-group {
    display: inline-flex; gap: 4px; padding: 3px; border-radius: 11px;
    background: var(--surface-2); border: 1px solid var(--border);
  }
  .range-btn { padding: 5px 12px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font-size: 12px; }
  .range-btn.active { background: var(--surface); color: var(--sage); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.06); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 17px;
    display: flex; flex-direction: column; gap: 8px; box-shadow: var(--shadow);
    transition: border-color 0.2s, transform 0.15s;
  }
  .card:hover { border-color: var(--border-strong); transform: translateY(-2px); }
  .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .card-title { font-size: 12.5px; color: var(--muted); font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
  .card-date { font-size: 11px; color: var(--subtle); }
  .card-val { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .card-val span { font-size: 13px; font-weight: 600; color: var(--muted); margin-left: 4px; }
  .card-stats { display: flex; gap: 12px; font-size: 11.5px; color: var(--muted); }
  .spark { width: 100%; height: 50px; margin-top: 4px; }

  /* Panels, tables, Tutorial */
  .panel {
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 22px; margin-bottom: 16px; box-shadow: var(--shadow);
  }
  .panel h3 { margin: 0 0 12px; font-size: 16px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .banner {
    background: var(--surface-2); border: 1px solid var(--border);
    border-radius: 14px; padding: 12px 16px; font-size: 12.5px; color: var(--muted); margin-bottom: 18px;
  }
  .banner.allergy {
    background: var(--coral-soft); border-color: rgba(217, 72, 72, 0.35); color: var(--coral);
  }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr:last-child td { border-bottom: none; }
  .badge {
    display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--muted);
  }
  .badge.active { border-color: rgba(31, 122, 92, 0.35); color: var(--sage); background: var(--sage-soft); }
  .note-box {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 13px;
    padding: 14px; margin-bottom: 10px;
  }
  .note-box.deferred {
    content-visibility: auto;
    contain-intrinsic-size: auto none auto 96px;
  }
  .note-disclosure { margin-top: 8px; }
  .note-disclosure > summary {
    cursor: pointer; font-size: 12.5px; font-weight: 600; color: var(--sage);
    user-select: none;
  }
  .note-text { white-space: pre-wrap; font-size: 13px; color: var(--muted); margin-top: 8px; max-height: 320px; overflow-y: auto; line-height: 1.55; }
  input[type="search"] {
    width: 100%; max-width: 520px; padding: 12px 16px; border-radius: 13px;
    border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 14px; outline: none;
  }
  input[type="search"]:focus { border-color: var(--sage); box-shadow: 0 0 0 3px var(--sage-soft); }

  /* Feature & Tutorial cards */
  .feature-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-top: 14px; }
  .feature-card {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 15px; padding: 16px;
  }
  .feature-card h4 { margin: 0 0 6px; font-size: 14.5px; color: var(--text); }
  .feature-card p { margin: 0; font-size: 13px; color: var(--muted); line-height: 1.5; }
  .step-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; margin-top: 14px; }
  .step-card {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 15px; padding: 18px;
  }
  .step-num {
    width: 28px; height: 28px; border-radius: 999px; background: var(--sage-fill); color: #fff;
    display: inline-flex; align-items: center; justify-content: center; font-weight: 800; font-size: 13px; margin-bottom: 10px;
  }
  .step-card h4 { margin: 0 0 6px; font-size: 15px; }
  .step-card p { margin: 0; font-size: 13px; color: var(--muted); }
  .agent-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-top: 14px; }
  .agent-card {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 15px; padding: 16px;
    display: flex; flex-direction: column; gap: 8px;
  }
  .agent-card h4 { margin: 0; font-size: 14.5px; display: flex; align-items: center; justify-content: space-between; }
  .agent-card p { margin: 0; font-size: 12.5px; color: var(--muted); }
  pre {
    background: var(--code-bg); border: 1px solid var(--border); border-radius: 11px;
    padding: 11px 13px; overflow-x: auto; font-size: 12px; color: var(--code-text); margin: 0;
  }
  .copy-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .copy-btn { padding: 5px 11px; font-size: 11.5px; border-radius: 8px; }
  .prompt-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .prompt-chip {
    font-size: 12.5px; padding: 7px 13px; border-radius: 999px;
    background: var(--sage-soft); border: 1px solid rgba(27, 107, 80, 0.28); color: var(--sage); font-weight: 600;
  }
  .empty { color: var(--muted); font-size: 13px; padding: 12px 0; }
  .hidden { display: none; }
  .clickable { cursor: pointer; }
  .clickable:hover { border-color: var(--sage); }
  .inspect-hint { font-size: 11.5px; color: var(--sage); font-weight: 600; }
  dialog.detail-dialog {
    width: min(780px, calc(100vw - 32px)); max-width: 780px; max-height: 88vh; max-height: 88dvh;
    margin: auto; padding: 0; color: var(--text);
    background: var(--surface); border: 1px solid var(--border-strong); border-radius: 22px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.42);
  }
  dialog.detail-dialog[open] {
    display: flex; flex-direction: column; overflow: hidden;
  }
  dialog.detail-dialog:modal {
    overscroll-behavior: contain;
  }
  dialog.detail-dialog::backdrop {
    overflow: hidden; overscroll-behavior: contain; background: rgba(15, 13, 11, 0.68);
  }
  body:has(dialog.detail-dialog[open]) .pulse,
  body:has(dialog.detail-dialog[open]) .heart-beat {
    animation-play-state: paused;
  }
  .modal-head {
    flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 20px 24px 14px; border-bottom: 1px solid var(--border); background: var(--surface);
  }
  .modal-head h3 { margin: 0; font-size: 19px; font-weight: 700; }
  .modal-body {
    flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch; padding: 16px 24px 24px;
  }
  .stage-bar {
    display: flex; height: 14px; border-radius: 999px; overflow: hidden;
    background: var(--ring-track); margin: 10px 0 8px;
  }
  .session-card {
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 15px;
    padding: 15px; margin-bottom: 12px;
  }
  .session-card:nth-child(n + 5) {
    content-visibility: auto; contain-intrinsic-size: auto 180px;
  }
  .session-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; }
  .session-metrics { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .awake-list { font-size: 12px; color: var(--muted); margin-top: 8px; line-height: 1.5; }
  .doctor-story {
    margin: 11px 0 12px; padding: 13px 15px; border-radius: 13px;
    background: var(--surface); border: 1px solid var(--border);
    border-left: 3.5px solid var(--sage);
    font-size: 14px; line-height: 1.62; color: var(--text);
  }
  .doctor-story p { margin: 0 0 8px; }
  .doctor-story p:last-child { margin: 0; }
  .stage-legend { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .stage-chip {
    display: inline-flex; align-items: center; gap: 7px;
    font-size: 12.5px; font-weight: 500; padding: 5px 11px; border-radius: 10px;
    background: var(--surface); border: 1px solid var(--border); color: var(--text);
  }
  .stage-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
  .device-caption { margin-top: 9px; font-size: 12px; color: var(--muted); }

  /* Marlow — Floating River-Otter Health Guide & Non-Blocking Docked Drawer */
  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
  }
  @media (min-width: 980px) {
    body.marlow-open .wrap {
      max-width: 1580px;
      padding-right: 420px;
      transition: padding-right 0.22s ease;
    }
  }
  .marlow-launcher {
    position: fixed; right: 20px; bottom: calc(20px + env(safe-area-inset-bottom, 0px)); z-index: 30;
    display: inline-flex; align-items: center; gap: 11px;
    min-height: 60px; padding: 6px 18px 6px 7px; border-radius: 999px;
    background: var(--surface); color: var(--text);
    border: 1.5px solid var(--border-strong);
    box-shadow: 0 12px 32px rgba(28, 25, 23, 0.16);
    cursor: pointer; text-align: left;
    transition: transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease;
  }
  .marlow-launcher:hover {
    border-color: var(--sage);
    transform: translateY(-2px);
    box-shadow: 0 16px 36px rgba(27, 107, 80, 0.18);
  }
  .marlow-launcher:focus-visible { outline: 2px solid var(--sage); outline-offset: 3px; }
  .marlow-launcher.hidden { display: none; }
  .marlow-avatar-lg { width: 46px; height: 46px; flex-shrink: 0; display: block; }
  .marlow-avatar-sm { width: 38px; height: 38px; flex-shrink: 0; display: block; }
  .marlow-svg { width: 100%; height: 100%; display: block; }
  .marlow-launcher-copy { display: flex; flex-direction: column; line-height: 1.2; }
  .marlow-launcher-title { font-size: 14px; font-weight: 700; letter-spacing: -0.01em; color: var(--text); }
  .marlow-launcher-sub { font-size: 11.5px; color: var(--muted); font-weight: 500; margin-top: 2px; }

  @keyframes marlow-breathe {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-1.5px) scale(1.022); }
  }
  @keyframes marlow-blink {
    0%, 93%, 100% { transform: scaleY(1); }
    96% { transform: scaleY(0.12); }
  }
  @keyframes marlow-tilt {
    0%, 100% { transform: rotate(-3deg) translateY(-1px); }
    50% { transform: rotate(3deg) translateY(0); }
  }
  @keyframes marlow-speak {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-2.5px) scale(1.04); }
  }
  @keyframes marlow-wave-bar {
    0%, 100% { transform: scaleY(0.35); opacity: 0.55; }
    50% { transform: scaleY(1); opacity: 1; }
  }
  @keyframes marlow-dot {
    0%, 80%, 100% { opacity: 0.28; transform: scale(0.85); }
    40% { opacity: 1; transform: scale(1.1); }
  }
  @media (prefers-reduced-motion: no-preference) {
    .marlow-character { transform-origin: 64px 80px; animation: marlow-breathe 5.6s ease-in-out infinite; }
    .marlow-eyes { transform-origin: 64px 52px; animation: marlow-blink 6.4s ease-in-out infinite; }
    .is-thinking .marlow-character { animation: marlow-tilt 1.3s ease-in-out infinite; }
    .is-speaking .marlow-character { animation: marlow-speak 0.72s ease-in-out infinite; }
    .marlow-wave.active i { animation: marlow-wave-bar 0.85s ease-in-out infinite; }
    .marlow-wave.active i:nth-child(2) { animation-delay: 0.16s; }
    .marlow-wave.active i:nth-child(3) { animation-delay: 0.32s; }
  }
  body:has(dialog.detail-dialog[open]) .marlow-character,
  body:has(dialog.detail-dialog[open]) .marlow-eyes,
  body:has(dialog.detail-dialog[open]) .marlow-wave i {
    animation-play-state: paused;
  }
  .marlow-launcher.voice-live {
    border-color: var(--sage);
    box-shadow: 0 0 0 3px var(--sage-soft), 0 14px 34px rgba(27, 107, 80, 0.24);
  }

  .marlow-drawer {
    position: fixed; top: 12px; right: 12px; bottom: 12px; width: min(396px, calc(100vw - 24px)); z-index: 30;
    max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px);
    display: flex; flex-direction: column;
    background: var(--surface); color: var(--text);
    border: 1px solid var(--border-strong); border-radius: 22px;
    box-shadow: 0 20px 54px rgba(15, 13, 11, 0.20);
    overflow: hidden;
  }
  .marlow-drawer.hidden { display: none; }
  .marlow-head {
    flex-shrink: 0; padding: 14px 16px 12px;
    background: var(--surface-2); border-bottom: 1px solid var(--border);
  }
  .marlow-head-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  .marlow-identity { display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 auto; }
  .marlow-title-wrap { min-width: 0; flex: 1 1 auto; }
  .marlow-title-wrap h2 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -0.015em; }
  .marlow-scope-line { font-size: 12px; color: var(--muted); margin-top: 1px; white-space: normal; line-height: 1.3; }
  .marlow-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .marlow-icon-btn {
    min-width: 38px; min-height: 38px; padding: 6px 10px; border-radius: 10px;
    font-size: 12.5px; font-weight: 600; background: var(--surface); border: 1px solid var(--border);
    color: var(--text); cursor: pointer;
  }
  .marlow-icon-btn:hover { border-color: var(--sage); color: var(--sage); }
  .marlow-size-btn { display: none; }
  .marlow-profiles {
    display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 10px;
  }
  .marlow-profiles-label { font-size: 11px; font-weight: 700; color: var(--subtle); text-transform: uppercase; letter-spacing: 0.04em; margin-right: 4px; }
  .marlow-prof-pill {
    padding: 4px 11px; min-height: 30px; border-radius: 999px; font-size: 12px; font-weight: 600;
    background: var(--surface); border: 1px solid var(--border); color: var(--muted); cursor: pointer;
  }
  .marlow-prof-pill.active {
    background: var(--sage-fill); border-color: var(--sage-fill); color: #ffffff;
  }

  .marlow-voice-bar {
    display: flex; flex-wrap: wrap; align-items: center; gap: 7px;
    margin-top: 10px; padding: 8px 10px; border-radius: 13px;
    background: var(--surface); border: 1px solid var(--border);
  }
  .marlow-voice-bar.is-live {
    border-color: var(--sage);
    box-shadow: 0 0 0 2px var(--sage-soft);
  }
  .marlow-voice-bar.hidden { display: none; }
  .marlow-voice-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 36px; padding: 6px 12px; border-radius: 999px;
    font-size: 12.5px; font-weight: 700; cursor: pointer;
    background: var(--sage-fill); border: 1px solid var(--sage-fill); color: #ffffff;
    transition: opacity 0.15s ease, transform 0.12s ease;
  }
  .marlow-voice-btn:hover:not(:disabled) { opacity: 0.93; }
  .marlow-voice-btn:focus-visible,
  .marlow-mute-btn:focus-visible,
  .marlow-voice-select:focus-visible { outline: 2px solid var(--sage); outline-offset: 2px; }
  .marlow-voice-btn.is-active {
    background: var(--coral-fill); border-color: var(--coral-fill); color: #ffffff;
  }
  .marlow-voice-btn:disabled {
    opacity: 0.58; cursor: not-allowed;
  }
  .marlow-voice-ic { width: 14px; height: 14px; flex-shrink: 0; display: block; }
  .marlow-mute-btn {
    display: inline-flex; align-items: center; justify-content: center;
    min-height: 36px; padding: 6px 11px; border-radius: 999px;
    font-size: 12px; font-weight: 600; cursor: pointer;
    background: var(--surface-2); border: 1px solid var(--border-strong); color: var(--text);
  }
  .marlow-mute-btn.is-muted {
    background: var(--amber-soft); border-color: var(--amber); color: var(--amber);
  }
  .marlow-mute-btn.hidden { display: none; }
  .marlow-voice-select {
    min-height: 34px; max-width: 142px; padding: 4px 8px; border-radius: 9px;
    font-size: 12px; font-weight: 600; font-family: inherit;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    cursor: pointer;
  }
  .marlow-voice-select.hidden { display: none; }
  .marlow-voice-status-wrap {
    display: inline-flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 90px;
  }
  .marlow-wave {
    display: inline-flex; align-items: center; gap: 2.5px; height: 14px; flex-shrink: 0;
  }
  .marlow-wave i {
    width: 3px; height: 12px; border-radius: 2px; background: var(--sage);
    display: inline-block; transform-origin: center; transform: scaleY(0.42); opacity: 0.5;
  }
  .marlow-wave.speaking i { background: var(--sage); opacity: 1; }
  .marlow-wave.muted i { background: var(--amber); transform: scaleY(0.28); opacity: 0.7; }
  .marlow-voice-status {
    font-size: 12px; color: var(--muted); line-height: 1.3; overflow-wrap: break-word;
  }
  .marlow-voice-bar.is-live .marlow-voice-status {
    color: var(--text); font-weight: 600;
  }

  .marlow-messages {
    flex: 1 1 0%; min-height: 80px; overflow-y: auto; overscroll-behavior: contain;
    padding: 14px 15px; display: flex; flex-direction: column; gap: 11px;
  }
  .marlow-msg {
    max-width: 92%; padding: 11px 13px; border-radius: 15px;
    font-size: 13.5px; line-height: 1.52; overflow-wrap: break-word;
  }
  .marlow-msg.assistant {
    align-self: flex-start; background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
    border-top-left-radius: 5px;
  }
  .marlow-msg.user {
    align-self: flex-end; background: var(--sage-fill); color: #ffffff;
    border-bottom-right-radius: 5px;
  }
  .marlow-msg.is-live {
    border-style: dashed;
  }
  .marlow-voice-tag {
    display: inline-block; font-size: 10.5px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.04em; opacity: 0.84; margin-bottom: 4px;
  }
  .marlow-msg p { margin: 0 0 7px; }
  .marlow-msg p:last-child { margin-bottom: 0; }
  .marlow-msg ul { margin: 4px 0 7px; padding-left: 18px; }
  .marlow-msg li { margin-bottom: 3px; }
  .marlow-cites {
    display: flex; flex-wrap: wrap; gap: 5px; margin-top: 8px; padding-top: 7px;
    border-top: 1px dashed var(--border);
  }
  .marlow-cite {
    font-size: 11px; font-weight: 600; color: var(--sage); background: var(--sage-soft);
    padding: 2px 8px; border-radius: 999px;
  }
  .marlow-thinking {
    display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; color: var(--muted);
  }
  .marlow-thinking i {
    width: 6px; height: 6px; border-radius: 50%; background: var(--sage); display: inline-block;
    animation: marlow-dot 1.2s infinite ease-in-out;
  }
  .marlow-thinking i:nth-child(2) { animation-delay: 0.18s; }
  .marlow-thinking i:nth-child(3) { animation-delay: 0.36s; }

  .marlow-chips {
    flex-shrink: 0; display: flex; flex-wrap: wrap; gap: 6px; max-height: 116px; overflow-y: auto;
    padding: 8px 14px; border-top: 1px solid var(--border); background: var(--surface);
    scrollbar-width: thin;
  }
  .marlow-chip {
    flex-shrink: 0; padding: 5px 10px; min-height: 30px; border-radius: 999px;
    font-size: 12px; font-weight: 600; background: var(--surface-2); border: 1px solid var(--border);
    color: var(--text); cursor: pointer; white-space: nowrap;
  }
  .marlow-chip:hover { border-color: var(--sage); color: var(--sage); background: var(--sage-soft); }

  .marlow-composer {
    flex-shrink: 0; padding: 10px 14px calc(10px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--border); background: var(--surface-2);
  }
  .marlow-form { display: flex; align-items: flex-end; gap: 8px; min-width: 0; }
  .marlow-form textarea {
    flex: 1 1 auto; min-width: 0; min-height: 44px; max-height: 112px; resize: vertical;
    padding: 10px 12px; border-radius: 13px; border: 1px solid var(--border-strong);
    background: var(--surface); color: var(--text);
    font-family: inherit; font-size: 16px; line-height: 1.4; outline: none;
  }
  .marlow-form textarea:focus { border-color: var(--sage); box-shadow: 0 0 0 3px var(--sage-soft); }
  .marlow-send-btn {
    flex-shrink: 0; min-width: 60px; min-height: 44px; padding: 10px 14px; border-radius: 13px;
    background: var(--sage-fill); border: 1px solid var(--sage-fill); color: #ffffff;
    font-weight: 700; font-size: 13.5px; cursor: pointer;
  }
  .marlow-send-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .marlow-foot {
    margin-top: 6px; font-size: 11px; color: var(--subtle); text-align: center;
  }
  .clickable:focus-visible { outline: 2px solid var(--sage); outline-offset: 2px; }

  @media (max-width: 979px) {
    .marlow-drawer {
      top: auto; left: 8px; right: 8px; bottom: 8px; width: auto;
      height: min(74vh, calc(100vh - 16px)); height: min(74dvh, calc(100dvh - 16px));
      max-height: calc(100vh - 16px); max-height: calc(100dvh - 16px);
      border-radius: 20px;
    }
    .marlow-drawer.expanded {
      height: min(90vh, calc(100vh - 16px)); height: min(90dvh, calc(100dvh - 16px));
    }
    .marlow-size-btn { display: inline-flex; align-items: center; justify-content: center; }
    .marlow-icon-btn { min-width: 40px; min-height: 40px; padding: 5px 9px; }
  }

  /* 200% browser zoom & compact-height viewports (keeps >= 190px message thread + 100% visible Ask button) */
  @media (max-height: 620px), (max-width: 979px) and (max-height: 900px) {
    .marlow-head { padding: 6px 10px; }
    .marlow-avatar-sm { width: 26px; height: 26px; }
    .marlow-title-wrap h2 { font-size: 14px; }
    .marlow-scope-line { font-size: 11px; }
    .marlow-profiles { margin-top: 4px; gap: 4px; }
    .marlow-prof-pill { min-height: 23px; padding: 1px 8px; font-size: 11px; }
    .marlow-voice-bar { margin-top: 4px; padding: 3px 7px; gap: 5px; }
    .marlow-voice-btn, .marlow-mute-btn { min-height: 26px; padding: 2px 8px; font-size: 11px; }
    .marlow-voice-select { min-height: 26px; padding: 1px 5px; font-size: 11px; max-width: 118px; }
    .marlow-voice-status { font-size: 11px; }
    .marlow-messages { padding: 8px 10px; gap: 7px; }
    .marlow-chips {
      flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; max-height: 30px;
      padding: 3px 9px; gap: 5px; scrollbar-width: none;
    }
    .marlow-chips::-webkit-scrollbar { display: none; }
    .marlow-chip { min-height: 22px; padding: 1px 8px; font-size: 11px; }
    .marlow-composer { padding: 5px 9px calc(5px + env(safe-area-inset-bottom, 0px)); }
    .marlow-form textarea { height: 34px; min-height: 34px; max-height: 68px; padding: 5px 9px; font-size: 16px; }
    .marlow-send-btn { min-height: 34px; padding: 5px 11px; }
    .marlow-foot { display: none; }
  }

  @media (max-height: 500px) {
    .marlow-drawer {
      top: 4px; bottom: 4px; height: auto;
      max-height: calc(100vh - 8px); max-height: calc(100dvh - 8px);
    }
    .marlow-avatar-sm { display: none; }
    .marlow-scope-line { display: none; }
    .marlow-voice-select { display: none; }
    .marlow-icon-btn { min-height: 26px; min-width: 28px; padding: 2px 7px; font-size: 11px; }
  }
  .access-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-top: 14px; }
  .access-form { display: flex; flex-direction: column; gap: 10px; background: var(--surface-2); border: 1px solid var(--border); border-radius: 14px; padding: 14px; margin-top: 12px; }
  .access-form input[type="text"], .access-form input[type="email"], .access-form input[type="password"], .access-form select {
    width: 100%; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border-strong);
    background: var(--surface); color: var(--text); font-size: 13px; font-family: inherit;
  }
  .access-checks { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12.5px; color: var(--text); }
  .access-checks label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; font-weight: 600; }
  .pill.role-master { border-color: rgba(31, 122, 92, 0.35); color: var(--sage); background: var(--sage-soft); font-weight: 600; }
  .pill.role-scoped { border-color: var(--border-strong); color: var(--text); font-weight: 600; }
</style>
</head>
<body>
<div class="wrap">
  ${demoBannerHtml}
  <header>
    <div class="brand">
      <div class="brand-icon">
        <img src="/icon.png" alt="ChartBridge" width="40" height="40" />
      </div>
      <div>
        <h1>ChartBridge</h1>
        <p>Personal Health Cockpit &amp; Private AI Chart Assistant</p>
      </div>
    </div>
    <div class="controls">
      <div class="profile-switcher hidden" id="profile-switcher" role="group" aria-label="Switch health profile"></div>
      <span class="pill hidden" id="pill-viewer"></span>
      <span class="pill" id="pill-google"><span class="dot"></span>Google Health</span>
      <span class="pill" id="pill-epic"><span class="dot"></span>Epic / LiveWell</span>
      <button class="primary" id="btn-live-sync">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="23 4 23 10 17 10"></polyline><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path></svg>
        Refresh Live
      </button>
      <button id="btn-sync">Full Sync</button>
      <button id="btn-theme" title="Switch light or dark theme">Dark Mode</button>
      ${signOutBtnHtml}
      <span class="toast" id="sync-status"></span>
    </div>
  </header>

  <nav class="tabs">
    <button class="tab active" data-tab="google">Live &amp; Google Health</button>
    <button class="tab" data-tab="chart">Medical Chart (LiveWell)</button>
    <button class="tab" data-tab="search">Search Records</button>
    <button class="tab" id="tab-btn-agents" data-tab="agents">Connect AI Agents</button>
    <button class="tab hidden" id="tab-btn-access" data-tab="access">Accounts &amp; Access</button>
    <button class="tab" data-tab="tutorial">Tutorial &amp; Features</button>
  </nav>

  <section id="view-google">
    <div id="profile-disconnected-banner" class="banner hidden"></div>
    <div class="live-header">
      <div class="live-title-group">
        <h2>Today's Vitals</h2>
        <span class="live-badge"><span class="pulse"></span><span id="live-badge-text">On-Demand Fresh · Zero Idle Polling</span></span>
      </div>
      <span class="card-date" id="live-updated">Checking latest watch data...</span>
    </div>

    <div class="hero-grid">
      <div class="hero-card hr-accent clickable" tabindex="0" role="button" aria-label="Inspect Heart Rate details" data-detail-type="heart-rate" data-detail-title="Heart Rate">
        <div class="hero-top">
          <div>
            <div class="eyebrow">
              <svg class="heart-beat" width="15" height="15" viewBox="0 0 24 24" fill="var(--coral)" stroke="var(--coral)" stroke-width="1.5"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
              Heart Rate
            </div>
            <div class="hero-val num" id="live-hr">—<span>bpm</span></div>
            <div class="hero-sub" id="live-hr-sub">Tap Refresh Live for your newest watch reading.</div>
            <div class="stat-pills" id="live-hr-pills"></div>
          </div>
          <span class="inspect-hint">Details →</span>
        </div>
        <div id="live-hr-chart"></div>
        <div class="axis-row"><span>Earlier today</span><span>Latest reading</span></div>
      </div>

      <div class="hero-card steps-accent clickable" tabindex="0" role="button" aria-label="Inspect Steps and Activity details" data-detail-type="steps" data-detail-title="Steps">
        <div class="hero-top">
          <div>
            <div class="eyebrow">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--sage)" stroke-width="2.3"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"></path></svg>
              Today's Steps &amp; Activity
            </div>
            <div class="hero-val num" id="live-steps">—<span>steps</span></div>
            <div class="hero-sub" id="live-steps-sub">Daily goal: 10,000 steps</div>
            <div class="ring-legend" id="live-ring-legend"></div>
          </div>
          <div style="display:flex; flex-direction:column; align-items:flex-end; gap:4px;">
            <span class="inspect-hint">Details →</span>
            <div id="live-steps-ring"></div>
          </div>
        </div>
        <div id="live-steps-chart"></div>
        <div class="axis-row"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>11p</span></div>
      </div>
    </div>

    <div class="mini-row" id="live-mini-row"></div>

    <div class="section-bar">
      <h2>Historical Trends</h2>
      <div class="range-group" id="overview-range-group">
        <button class="range-btn" data-days="7">7d</button>
        <button class="range-btn active" data-days="30">30d</button>
        <button class="range-btn" data-days="90">90d</button>
        <button class="range-btn" data-days="365">1y</button>
        <button class="range-btn" data-days="3650">All</button>
      </div>
    </div>
    <div id="google-grid" class="grid"></div>
    <div id="google-empty" class="panel empty hidden">No Google Health metrics cached for this window yet. Click <strong>Full Sync</strong> to pull your latest history.</div>
  </section>

  <section id="view-chart" class="hidden">
    <div id="epic-disconnected-banner" class="banner hidden"></div>
    <div id="allergy-banner" class="banner allergy hidden"></div>
    <div class="panel">
      <h3>Patient Summary</h3>
      <div id="patient-demographics" class="empty">Loading...</div>
    </div>
    <div class="panel">
      <h3>Medications</h3>
      <div id="meds-wrap"></div>
    </div>
    <div class="panel">
      <h3>Conditions</h3>
      <div id="conds-wrap"></div>
    </div>
    <div class="panel">
      <h3>Clinical Vitals &amp; Labs (Epic)</h3>
      <div id="epic-vitals-wrap"></div>
    </div>
    <div class="panel">
      <h3>Immunizations</h3>
      <div id="imm-wrap"></div>
    </div>
    <div class="panel">
      <h3>Visit Notes</h3>
      <div id="notes-wrap"></div>
    </div>
  </section>

  <section id="view-search" class="hidden">
    <div class="section-bar">
      <h2>Search Across Google Health &amp; Medical Chart</h2>
    </div>
    <div style="margin-bottom: 14px;">
      <input type="search" id="search-input" placeholder="Search heart rate, steps, medications, conditions, labs, visit notes..." />
    </div>
    <div id="search-results" class="panel empty">Type at least 2 characters to search your encrypted health cache.</div>
  </section>

  <section id="view-agents" class="hidden">
    <div class="panel">
      <h3>Connect Gemini, Claude, ChatGPT &amp; Grok to Your Health Data</h3>
      <p style="color:var(--muted); font-size:13.5px; margin:0 0 14px;">
        ChartBridge gives your AI assistants <strong>read-only</strong> access to your live vitals and medical chart through 9 specialized MCP tools (including <code>get_live_vitals</code>, which automatically pulls fresh Google Health data when you ask for your heart rate or steps).
      </p>
      <div class="copy-row" style="margin-bottom:8px;">
        <span style="font-size:12.5px; font-weight:700;">Your Private HTTPS MCP Endpoint</span>
        <button class="copy-btn" data-copy="${safeEndpoint}">Copy URL</button>
      </div>
      <pre>${safeEndpoint}</pre>

      <div class="agent-grid">
        <div class="agent-card">
          <h4>Grok Bot (Voice &amp; Chat) <span class="badge active">Capability URL</span></h4>
          <p>Open Grok → <strong>Connect Apps → Add Custom MCP</strong> and paste <code>${safeEndpoint}/&lt;YOUR_TOKEN&gt;</code>. No extra headers needed.</p>
        </div>
        <div class="agent-card">
          <h4>ChatGPT (Voice &amp; Chat) <span class="badge active">Remote MCP</span></h4>
          <p>Open ChatGPT → <strong>Settings → Connectors → Add Custom MCP</strong>, enter <code>${safeEndpoint}</code> with header <code>Authorization: Bearer &lt;YOUR_TOKEN&gt;</code>.</p>
        </div>
        <div class="agent-card">
          <h4>Claude (Desktop / Code / Mobile) <span class="badge active">Remote or Local</span></h4>
          <p>Connect remotely via Custom Connector (Bearer auth) for mobile voice, or use the local server already configured on your Mac.</p>
        </div>
        <div class="agent-card">
          <h4>Gemini / Antigravity <span class="badge active">MCP Server</span></h4>
          <p>Already wired on your Mac, or connect remotely to <code>${safeEndpoint}</code> with Bearer auth.</p>
        </div>
      </div>
    </div>
  </section>

  <section id="view-tutorial" class="hidden">
    <div class="panel">
      <h3>How ChartBridge Works (Plain English)</h3>
      <p style="color:var(--muted); font-size:14px; margin:0;">
        ChartBridge is your private bridge between your <strong>Pixel Watch / Google Health</strong> data, your <strong>Epic MyChart / LiveWell</strong> medical chart, and the <strong>AI assistants</strong> you already use every day (Gemini, Claude, ChatGPT, and Grok). Everything stays encrypted on your own machine or private server—never sold, never shared, and strictly read-only.
      </p>

      <div class="step-list">
        <div class="step-card">
          <div class="step-num">1</div>
          <h4>Refresh Live Vitals Anytime</h4>
          <p>Instead of wasting API calls polling in the background 24/7, ChartBridge pulls fresh Heart Rate &amp; Steps automatically when you open this page (if older than 45 seconds) or whenever you click <strong>Refresh Live</strong>.</p>
        </div>
        <div class="step-card">
          <div class="step-num">2</div>
          <h4>Connect Your Favorite AI</h4>
          <p>Open the <strong>Connect AI Agents</strong> tab to link Gemini, Claude, ChatGPT, or Grok. When you ask an AI for your heart rate or steps, ChartBridge automatically grabs a fresh reading if the cache is over 1 minute old.</p>
        </div>
        <div class="step-card">
          <div class="step-num">3</div>
          <h4>Ask Plain-English Questions</h4>
          <p>Speak or type everyday questions—summarize your chart, explain medical terms or prescriptions, spot sleep and heart-rate trends, or draft a smart list of questions before your next doctor visit.</p>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Everything You Can Do With ChartBridge</h3>
      <div class="feature-grid">
        <div class="feature-card">
          <h4>Live Heart Rate &amp; Steps</h4>
          <p>See your latest Pixel Watch heart rate, today's low/average/peak BPM curve, hourly step bars, and daily Activity Rings—right in your browser or by voice.</p>
        </div>
        <div class="feature-card">
          <h4>All Medical Records in One Place</h4>
          <p>View your Epic / LiveWell allergies, active medications, conditions, clinical vitals, immunizations, and full visit notes without digging through portals.</p>
        </div>
        <div class="feature-card">
          <h4>Plain-English Explanations</h4>
          <p>Ask your AI to translate medical jargon, explain why you take each medication, or clarify what a recent visit note means in everyday language.</p>
        </div>
        <div class="feature-card">
          <h4>Doctor Visit Preparation</h4>
          <p>Use the built-in <code>prepare_doctor_visit</code> prompt to generate a clean one-page summary of your recent vitals, medications, and 5 questions to ask your doctor.</p>
        </div>
        <div class="feature-card">
          <h4>7, 30 &amp; 90-Day Trends</h4>
          <p>Track resting heart rate, sleep duration, SpO2, weight, calories, active minutes, floors, and workouts over time—both visually here and via AI trend summaries.</p>
        </div>
        <div class="feature-card">
          <h4>100% Private &amp; Read-Only</h4>
          <p>Your records are sealed with AES-256-GCM encryption and protected by your private access token. AI agents can only read—never edit, delete, or message your doctor.</p>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Use with Gemini (Phone, Tablet &amp; Web) &amp; Google Home</h3>
      <div class="feature-grid">
        <div class="feature-card">
          <h4>Gemini Web &amp; Mobile (Live MCP)</h4>
          <p>Open <strong>gemini.google.com</strong> &rarr; <strong>Settings</strong> &rarr; <strong>Connected Apps</strong> &rarr; <strong>Custom apps</strong> &rarr; <strong>Add a custom app</strong>, and paste your private MCP URL (shown above). Once linked on the web, it works across both Gemini Web and the Gemini mobile app&mdash;just type or say <strong>@ChartBridge how did I sleep last night?</strong> with zero health data copied to Google&#39;s cloud.</p>
        </div>
        <div class="feature-card">
          <h4>Google Home Speakers &amp; Nest Hub</h4>
          <p>Because Google Home speakers do not yet support Custom MCP apps, ChartBridge includes an optional, strictly private <strong>Daily Health Brief</strong> Google Calendar event (wearable sleep/vitals summary only, zero clinical records, free/silent/non-shared). When enabled, say <strong>&ldquo;Hey Google, what&#39;s on my calendar today?&rdquo;</strong> from any Nest Hub or Google Home speaker.</p>
        </div>
      </div>
    </div>

    <div class="panel">
      <h3>Try Asking Your AI Assistant These Questions</h3>
      <p style="color:var(--muted); font-size:13px; margin:0 0 8px;">Once connected, just speak or type any of these in Gemini, Claude, ChatGPT, or Grok:</p>
      <div class="prompt-chips">
        <span class="prompt-chip">"What is my heart rate right now?"</span>
        <span class="prompt-chip">"How many steps have I taken today?"</span>
        <span class="prompt-chip">"Summarize my medical chart in plain English."</span>
        <span class="prompt-chip">"Explain my active medications and what each one is for."</span>
        <span class="prompt-chip">"How has my sleep and resting heart rate looked over the last 30 days?"</span>
        <span class="prompt-chip">"Help me prepare 5 questions for my next doctor's appointment."</span>
      </div>
    </div>
  </section>

  <section id="view-access" class="hidden">
    <div class="panel">
      <h3>Household Accounts &amp; Profile-Scoped Logins</h3>
      <p style="color:var(--muted); font-size:13.5px; margin:0;">
        <strong>Master accounts</strong> can view and compare every household profile and manage logins. <strong>Individual profile-limited accounts</strong> can view, search, and ask Marlow <em>only</em> about their assigned profile(s)—every other profile is hidden and blocked at the encrypted database layer.
      </p>
      <div class="access-grid">
        <div>
          <h4 style="margin:6px 0 8px; font-size:14.5px;">Authorized Google Sign-In Accounts</h4>
          <div id="access-emails-table"><div class="empty">Loading Google Sign-In rules...</div></div>
          <form class="access-form" id="access-email-form" action="/api/admin/access" method="POST">
            <strong style="font-size:13px;">Add or Update Google Account Access</strong>
            <input type="email" id="access-email-input" name="email" aria-label="Google email address" placeholder="Google email (e.g. family@gmail.com)" autocomplete="off" spellcheck="false" required />
            <input type="text" id="access-email-label" name="label" aria-label="Display label" placeholder="Display label (optional, e.g. Ariane)" autocomplete="off" />
            <select id="access-email-role" name="role" aria-label="Google account access role">
              <option value="scoped">Individual — Selected Profile(s) Only</option>
              <option value="master">Master — Access All Profiles</option>
            </select>
            <div class="access-checks" id="access-email-profiles"></div>
            <div style="display:flex; align-items:center; gap:10px;">
              <button type="submit" class="primary">Save Google Rule</button>
              <span class="toast" id="access-email-msg" role="status" aria-live="polite"></span>
            </div>
          </form>
        </div>

        <div>
          <h4 style="margin:6px 0 8px; font-size:14.5px;">Username &amp; Password Logins</h4>
          <div id="access-accounts-table"><div class="empty">Loading username/password logins...</div></div>
          <form class="access-form" id="access-account-form" action="/api/admin/access" method="POST">
            <strong style="font-size:13px;">Create or Update Username &amp; Password Login</strong>
            <input type="text" id="access-acc-username" name="username" aria-label="Login username" placeholder="Username (e.g. joe, dahlia, ariane)" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" required />
            <input type="password" id="access-acc-password" name="password" aria-label="Login password" placeholder="Password (min 8 chars; leave blank to keep existing)" autocomplete="new-password" />
            <input type="text" id="access-acc-label" name="label" aria-label="Display label" placeholder="Display label (optional)" autocomplete="off" />
            <select id="access-acc-role" name="role" aria-label="Login account access role">
              <option value="scoped">Individual — Selected Profile(s) Only</option>
              <option value="master">Master — Access All Profiles</option>
            </select>
            <div class="access-checks" id="access-acc-profiles"></div>
            <div style="display:flex; align-items:center; gap:10px;">
              <button type="submit" class="primary">Save Login Account</button>
              <span class="toast" id="access-acc-msg" role="status" aria-live="polite"></span>
            </div>
          </form>
        </div>
      </div>
    </div>
  </section>

  <div class="banner" style="margin-top:26px;">
    <strong>Private &amp; Read-Only:</strong> Encrypted at rest with AES-256-GCM. ChartBridge is not a medical device—always verify clinical decisions with a licensed healthcare professional.
  </div>
</div>

<dialog class="detail-dialog" id="detail-modal" aria-labelledby="detail-modal-title">
  <div class="modal-head">
    <div>
      <h3 id="detail-modal-title">Metric Details</h3>
      <div class="card-date" id="detail-modal-sub">Loading granular readings...</div>
    </div>
    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
      <div class="range-group" id="detail-range-group">
        <button type="button" class="range-btn" data-dhours="2">2h</button>
        <button type="button" class="range-btn" data-dhours="6">6h</button>
        <button type="button" class="range-btn active" data-dhours="24">24h</button>
        <button type="button" class="range-btn" data-dhours="168">7d</button>
        <button type="button" class="range-btn" data-dhours="720">30d</button>
      </div>
      <button type="button" id="detail-modal-close">Close</button>
    </div>
  </div>
  <div class="modal-body" id="detail-modal-body"><div class="empty">Loading...</div></div>
</dialog>

<button type="button" class="marlow-launcher" id="marlow-launcher" aria-controls="marlow-drawer" aria-expanded="false">
  <span class="marlow-avatar-lg">${MARLOW_OTTER_SVG}</span>
  <span class="marlow-launcher-copy">
    <span class="marlow-launcher-title">Ask Marlow</span>
    <span class="marlow-launcher-sub" id="marlow-launcher-sub">Personal health guide</span>
  </span>
</button>

<aside class="marlow-drawer hidden" id="marlow-drawer" aria-labelledby="marlow-title">
  <div class="marlow-head">
    <div class="marlow-head-top">
      <div class="marlow-identity">
        <span class="marlow-avatar-sm" id="marlow-header-avatar">${MARLOW_OTTER_SVG}</span>
        <div class="marlow-title-wrap">
          <h2 id="marlow-title">Marlow</h2>
          <div class="marlow-scope-line" id="marlow-scope-line" aria-live="polite">Viewing records</div>
        </div>
      </div>
      <div class="marlow-actions">
        <button type="button" class="marlow-icon-btn marlow-size-btn" id="marlow-size-btn" title="Expand or compact panel">Expand</button>
        <button type="button" class="marlow-icon-btn" id="marlow-reset-btn" title="Reset conversation for this profile">New</button>
        <button type="button" class="marlow-icon-btn" id="marlow-close-btn" aria-label="Minimize Marlow">Close</button>
      </div>
    </div>
    <div class="marlow-profiles" id="marlow-profiles" role="group" aria-label="Marlow active family profile"></div>
    <div class="marlow-voice-bar hidden" id="marlow-voice-bar" role="region" aria-label="Marlow live voice conversation">
      <button type="button" class="marlow-voice-btn" id="marlow-voice-btn" aria-pressed="false" title="Start a live two-way voice conversation with Marlow">
        <svg class="marlow-voice-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/>
          <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
          <line x1="12" y1="19" x2="12" y2="22"/>
        </svg>
        <span id="marlow-voice-btn-label">Talk Live</span>
      </button>
      <button type="button" class="marlow-mute-btn hidden" id="marlow-mute-btn" aria-pressed="false">Mute</button>
      <select class="marlow-voice-select" id="marlow-voice-select" aria-label="Choose Marlow's voice">
        <option value="Puck">Puck (Friendly)</option>
        <option value="Charon">Charon (Calm)</option>
        <option value="Orus">Orus (Steady)</option>
        <option value="Achird">Achird (Gentle)</option>
      </select>
      <div class="marlow-voice-status-wrap">
        <span class="marlow-wave" id="marlow-voice-wave" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="marlow-voice-status" id="marlow-voice-status" role="status" aria-live="polite">Two-way voice ready</span>
      </div>
    </div>
    <audio id="marlow-voice-audio" autoplay playsinline hidden></audio>
  </div>
  <div class="marlow-messages" id="marlow-messages" role="log" aria-live="polite"></div>
  <div class="marlow-chips" id="marlow-chips" aria-label="Suggested health questions"></div>
  <div class="marlow-composer">
    <form class="marlow-form" id="marlow-form">
      <label for="marlow-input" class="sr-only">Ask Marlow about medical history, sleep, exercise, or family profiles</label>
      <textarea id="marlow-input" rows="2" placeholder="Ask Marlow about sleep, exercise, meds, or visits..."></textarea>
      <button type="submit" class="marlow-send-btn" id="marlow-send">Ask</button>
    </form>
    <div class="marlow-foot">Grounded in your synced ChartBridge records &middot; Not medical advice</div>
  </div>
</aside>

<script>
(function () {
  const API_BASE = "${safeApiBase}";
  const IS_DEMO = API_BASE.indexOf("/demo") !== -1;
  let currentDays = 30;
  let currentProfile = "default";
  let profilesList = [];
  let currentViewer = null;
  let onProfileSwitchedHook = null;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const numFmt1 = typeof Intl !== "undefined" ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }) : null;
  const intFmt = typeof Intl !== "undefined" ? new Intl.NumberFormat() : null;
  const shortTimeFmt = typeof Intl !== "undefined" ? new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }) : null;
  const detailTimeFmt = typeof Intl !== "undefined" ? new Intl.DateTimeFormat([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;

  function safeStorageGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function safeStorageSet(key, val) {
    try { localStorage.setItem(key, val); } catch {}
  }
  function syncProfileUrl(profileId) {
    try {
      const u = new URL(location.href);
      if (profileId && profileId !== "default") u.searchParams.set("profile", profileId);
      else u.searchParams.delete("profile");
      history.replaceState(null, "", u.pathname + u.search + u.hash);
    } catch {}
  }

  function profileQs(prefix) {
    return currentProfile && currentProfile !== "default"
      ? prefix + "profile=" + encodeURIComponent(currentProfile)
      : "";
  }

  function updateDisconnectedBanner() {
    const active = profilesList.find((p) => p.id === currentProfile);
    const isScopedViewer = currentViewer && currentViewer.role === "scoped";
    const banner = document.getElementById("profile-disconnected-banner");
    if (banner) {
      if (active && !active.connected.googleHealth) {
        if (IS_DEMO) {
          banner.innerHTML =
            "<strong>" + esc(active.label) + " — Clinical-only demo profile.</strong> " +
            "Wearable sleep and step data are intentionally omitted on this profile to demonstrate source-aware medical chart guidance.";
        } else if (isScopedViewer) {
          banner.innerHTML =
            "<strong>" + esc(active.label) + " — Google Health wearables not linked yet.</strong> " +
            "Showing synced LiveWell medical records. Ask your household administrator if you'd like watch and sleep data connected.";
        } else {
          banner.innerHTML =
            "<strong>" + esc(active.label) + " — Medical chart profile.</strong> " +
            "Showing synced LiveWell clinical records for " + esc(active.label) + ". Google Health wearable sleep and step tracking isn't linked to this profile yet.";
        }
        banner.classList.remove("hidden");
      } else {
        banner.classList.add("hidden");
      }
    }
    const epicBanner = document.getElementById("epic-disconnected-banner");
    if (epicBanner) {
      if (active && !active.connected.epic) {
        if (IS_DEMO) {
          epicBanner.innerHTML =
            "<strong>" + esc(active.label) + " — Wearable-only demo profile.</strong> " +
            "Clinical LiveWell chart records are omitted on this demo profile.";
        } else if (isScopedViewer) {
          epicBanner.innerHTML =
            "<strong>" + esc(active.label) + " — LiveWell medical chart not linked yet.</strong> " +
            "Ask your household administrator to connect LiveWell access for " + esc(active.label) + ".";
        } else {
          epicBanner.innerHTML =
            "<strong>" + esc(active.label) + " — LiveWell medical chart not linked yet.</strong> " +
            "Connect " + esc(active.label) + "'s LiveWell patient or proxy chart to include medications, conditions, allergies, and visit notes.";
        }
        epicBanner.classList.remove("hidden");
      } else {
        epicBanner.classList.add("hidden");
      }
    }
  }

  function switchDashboardProfile(next) {
    if (!next || next === currentProfile) return;
    currentProfile = next;
    safeStorageSet("cb_profile", currentProfile);
    syncProfileUrl(currentProfile);
    renderProfileSwitcher();
    updateDisconnectedBanner();
    const searchEl = document.getElementById("search-input");
    if (searchEl) searchEl.value = "";
    const searchOut = document.getElementById("search-results");
    if (searchOut) searchOut.innerHTML = "Type at least 2 characters to search your encrypted health cache.";
    if (typeof onProfileSwitchedHook === "function") onProfileSwitchedHook(currentProfile);
    Promise.all([loadLive("fresh"), loadOverview(), loadRecords()]);
  }

  function renderProfileSwitcher() {
    const el = document.getElementById("profile-switcher");
    if (!el) return;
    if (!profilesList || profilesList.length <= 1) {
      el.classList.add("hidden");
      return;
    }
    el.classList.remove("hidden");
    el.innerHTML = profilesList.map((p) =>
      '<button type="button" class="profile-btn' + (p.id === currentProfile ? " active" : "") + '" aria-pressed="' + (p.id === currentProfile ? "true" : "false") + '" data-profile-id="' + esc(p.id) + '">' +
        esc(p.label) +
      '</button>'
    ).join("");
    el.querySelectorAll(".profile-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchDashboardProfile(btn.dataset.profileId || "default");
      });
    });
  }

  function applyViewerScopeUi() {
    const viewerPill = document.getElementById("pill-viewer");
    const accessTabBtn = document.getElementById("tab-btn-access");
    const agentsTabBtn = document.getElementById("tab-btn-agents");
    if (!currentViewer || IS_DEMO) {
      if (viewerPill) viewerPill.classList.add("hidden");
      if (accessTabBtn) accessTabBtn.classList.add("hidden");
      return;
    }
    if (viewerPill && currentViewer.subject !== "local") {
      viewerPill.classList.remove("hidden", "role-master", "role-scoped");
      if (currentViewer.role === "master") {
        viewerPill.classList.add("role-master");
        viewerPill.textContent = "Master · All Profiles";
        viewerPill.title = "Signed in as " + currentViewer.subject + " (Master access to all profiles)";
      } else {
        viewerPill.classList.add("role-scoped");
        const names = profilesList.map((p) => p.label).join(", ") || "Scoped";
        viewerPill.textContent = "Access · " + names;
        viewerPill.title = "Signed in as " + currentViewer.subject + " (limited to " + names + ")";
      }
    }
    if (currentViewer.role === "master") {
      if (accessTabBtn) accessTabBtn.classList.remove("hidden");
      if (agentsTabBtn) agentsTabBtn.classList.remove("hidden");
    } else {
      if (accessTabBtn) accessTabBtn.classList.add("hidden");
      if (agentsTabBtn) agentsTabBtn.classList.add("hidden");
    }
  }

  let adminProfilesCatalog = [];
  function renderProfileCheckboxes(containerId, selectId) {
    const wrap = document.getElementById(containerId);
    const sel = document.getElementById(selectId);
    if (!wrap || !sel) return;
    const isMaster = sel.value === "master";
    wrap.classList.toggle("hidden", isMaster);
    const catalog = adminProfilesCatalog.length > 0 ? adminProfilesCatalog : profilesList;
    wrap.innerHTML = catalog.map((p, idx) =>
      '<label><input type="checkbox" value="' + esc(p.id) + '"' + (idx === 0 ? " checked" : "") + " /> " + esc(p.label) + " (<code>" + esc(p.id) + "</code>)</label>"
    ).join("");
  }

  async function loadAdminAccess() {
    if (IS_DEMO || !currentViewer || currentViewer.role !== "master") return;
    try {
      const res = await fetch("/api/admin/access", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      adminProfilesCatalog = Array.isArray(data.profiles) ? data.profiles : profilesList;
      renderProfileCheckboxes("access-email-profiles", "access-email-role");
      renderProfileCheckboxes("access-acc-profiles", "access-acc-role");
      renderAdminAccessTables(data.emailRules || [], data.accounts || []);
    } catch {}
  }

  function formatScopeBadge(role, allowedProfiles) {
    if (role === "master" || allowedProfiles === "*") {
      return '<span class="badge active">Master · All profiles</span>';
    }
    const list = Array.isArray(allowedProfiles) ? allowedProfiles : [];
    const labels = list.map((id) => {
      const found = (adminProfilesCatalog || []).find((p) => p.id === id);
      return found ? found.label : id;
    });
    return '<span class="badge">Limited · ' + esc(labels.join(", ")) + "</span>";
  }

  function renderAdminAccessTables(emailRules, accounts) {
    const emailsEl = document.getElementById("access-emails-table");
    if (emailsEl) {
      if (!emailRules.length) {
        emailsEl.innerHTML = '<div class="empty">No Google Sign-In email rules configured yet.</div>';
      } else {
        emailsEl.innerHTML =
          "<table><thead><tr><th>Google Email</th><th>Access Scope</th><th></th></tr></thead><tbody>" +
          emailRules.map((r) =>
            "<tr><td><strong>" + esc(r.email) + "</strong>" + (r.label ? " <span style='color:var(--muted)'>(" + esc(r.label) + ")</span>" : "") + "</td>" +
            "<td>" + formatScopeBadge(r.role, r.allowedProfiles) + "</td>" +
            "<td style='text-align:right'>" +
            (r.lockedMaster
              ? "<span style='font-size:11px;color:var(--subtle)'>Env Master</span>"
              : '<button type="button" data-del-email="' + esc(r.email) + '" style="padding:4px 9px;font-size:11.5px;">Remove</button>') +
            "</td></tr>"
          ).join("") +
          "</tbody></table>";
        emailsEl.querySelectorAll("[data-del-email]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const email = btn.getAttribute("data-del-email");
            if (!email) return;
            const res = await fetch("/api/admin/access", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "delete_email", email }),
            });
            const out = await res.json().catch(() => ({}));
            if (res.ok) renderAdminAccessTables(out.emailRules || [], out.accounts || []);
          });
        });
      }
    }

    const accEl = document.getElementById("access-accounts-table");
    if (accEl) {
      if (!accounts.length) {
        accEl.innerHTML = '<div class="empty">No username/password accounts created yet. Create a Master or individual login below.</div>';
      } else {
        accEl.innerHTML =
          "<table><thead><tr><th>Username</th><th>Access Scope</th><th></th></tr></thead><tbody>" +
          accounts.map((a) =>
            "<tr><td><strong>" + esc(a.username) + "</strong>" + (a.label ? " <span style='color:var(--muted)'>(" + esc(a.label) + ")</span>" : "") + "</td>" +
            "<td>" + formatScopeBadge(a.role, a.allowedProfiles) + "</td>" +
            '<td style="text-align:right"><button type="button" data-del-acc="' + esc(a.username) + '" style="padding:4px 9px;font-size:11.5px;">Remove</button></td></tr>'
          ).join("") +
          "</tbody></table>";
        accEl.querySelectorAll("[data-del-acc]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const username = btn.getAttribute("data-del-acc");
            if (!username) return;
            const res = await fetch("/api/admin/access", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "delete_account", username }),
            });
            const out = await res.json().catch(() => ({}));
            if (res.ok) renderAdminAccessTables(out.emailRules || [], out.accounts || []);
          });
        });
      }
    }
  }

  const emailRoleSel = document.getElementById("access-email-role");
  if (emailRoleSel) emailRoleSel.addEventListener("change", () => renderProfileCheckboxes("access-email-profiles", "access-email-role"));
  const accRoleSel = document.getElementById("access-acc-role");
  if (accRoleSel) accRoleSel.addEventListener("change", () => renderProfileCheckboxes("access-acc-profiles", "access-acc-role"));

  const emailFormEl = document.getElementById("access-email-form");
  if (emailFormEl) {
    emailFormEl.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = document.getElementById("access-email-msg");
      msg.textContent = "";
      const email = document.getElementById("access-email-input").value.trim();
      const label = document.getElementById("access-email-label").value.trim();
      const roleVal = document.getElementById("access-email-role").value;
      const checked = Array.from(document.querySelectorAll("#access-email-profiles input:checked")).map((el) => el.value);
      const allowedProfiles = roleVal === "master" ? "*" : checked;
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "upsert_email", email, label: label || undefined, allowedProfiles }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        document.getElementById("access-email-input").value = "";
        document.getElementById("access-email-label").value = "";
        msg.textContent = "Saved!";
        renderAdminAccessTables(out.emailRules || [], out.accounts || []);
      } else {
        msg.textContent = out.error || "Could not save";
      }
    });
  }

  const accFormEl = document.getElementById("access-account-form");
  if (accFormEl) {
    accFormEl.addEventListener("submit", async (e) => {
      e.preventDefault();
      const msg = document.getElementById("access-acc-msg");
      msg.textContent = "";
      const username = document.getElementById("access-acc-username").value.trim();
      const password = document.getElementById("access-acc-password").value;
      const label = document.getElementById("access-acc-label").value.trim();
      const roleVal = document.getElementById("access-acc-role").value;
      const checked = Array.from(document.querySelectorAll("#access-acc-profiles input:checked")).map((el) => el.value);
      const allowedProfiles = roleVal === "master" ? "*" : checked;
      const res = await fetch("/api/admin/access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert_account",
          username,
          password: password || undefined,
          label: label || undefined,
          allowedProfiles,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok) {
        document.getElementById("access-acc-username").value = "";
        document.getElementById("access-acc-password").value = "";
        document.getElementById("access-acc-label").value = "";
        msg.textContent = "Saved!";
        renderAdminAccessTables(out.emailRules || [], out.accounts || []);
      } else {
        msg.textContent = out.error || "Could not save";
      }
    });
  }

  async function loadProfiles() {
    try {
      const urlProfile = new URLSearchParams(location.search).get("profile");
      const savedProfile = safeStorageGet("cb_profile");
      const desired = (urlProfile || savedProfile || "").trim().toLowerCase();
      const res = await fetch(API_BASE + "/profiles", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        profilesList = Array.isArray(data.profiles) ? data.profiles : [];
        currentViewer = data.viewer || null;
        const fallbackProf =
          (currentViewer && currentViewer.defaultProfile) ||
          (profilesList[0] && profilesList[0].id) ||
          "default";
        if (desired && profilesList.some((p) => p.id === desired)) {
          currentProfile = desired;
        } else {
          currentProfile = fallbackProf;
        }
        safeStorageSet("cb_profile", currentProfile);
        syncProfileUrl(currentProfile);
        applyViewerScopeUi();
        renderProfileSwitcher();
        updateDisconnectedBanner();
        if (currentViewer && currentViewer.role === "master" && !IS_DEMO) {
          void loadAdminAccess();
        }
      }
    } catch {}
  }

  /* Theme toggle (Warm Linen Light default / Warm Charcoal Dark) */
  const themeBtn = document.getElementById("btn-theme");
  function applyTheme(t) {
    if (t === "dark") {
      document.documentElement.setAttribute("data-theme", "dark");
      themeBtn.textContent = "Light Mode";
    } else {
      document.documentElement.removeAttribute("data-theme");
      themeBtn.textContent = "Dark Mode";
    }
    safeStorageSet("cb_theme", t);
  }
  applyTheme(safeStorageGet("cb_theme") || "light");
  themeBtn.addEventListener("click", () => {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    applyTheme(isDark ? "light" : "dark");
  });

  const logoutBtn = document.getElementById("btn-logout");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      logoutBtn.disabled = true;
      try {
        await fetch("/api/logout", { method: "POST" });
      } finally {
        location.href = "/";
      }
    });
  }

  const COLOR_BY_TYPE = {
    "heart-rate": "#d94848",
    "resting-heart-rate": "#c93b3b",
    "spo2": "#0f766e",
    "steps": "#1f7a5c",
    "distance": "#2e9b74",
    "active-minutes": "#4d7c0f",
    "floors": "#65a30d",
    "calories": "#d97706",
    "sleep": "#7c5cbf",
    "weight": "#8c6239",
    "body-fat": "#a16207",
    "exercise": "#15803d",
    "heart-rate-zone": "#ea580c",
    "hrv": "#9333ea",
    "respiratory-rate": "#0f766e",
  };

  function round1Js(n) {
    return Math.round(Number(n) * 10) / 10;
  }
  function round2Js(n) {
    return Math.round(Number(n) * 100) / 100;
  }
  function fmtInt(v) {
    const n = Number(v || 0);
    return intFmt ? intFmt.format(Math.round(n)) : String(Math.round(n));
  }
  function speakMins(mins) {
    if (mins === undefined || mins === null || !Number.isFinite(Number(mins))) return "0 minutes";
    const total = Math.max(0, Math.round(Number(mins)));
    if (total === 0) return "less than a minute";
    const h = Math.floor(total / 60);
    const m = total % 60;
    const hPart = h === 1 ? "1 hour" : h + " hours";
    const mPart = m === 1 ? "1 minute" : m + " minutes";
    if (h === 0) return mPart;
    if (m === 0) return hPart;
    return hPart + " and " + mPart;
  }
  function speakTimesJs(count) {
    const n = Math.max(0, Math.round(Number(count || 0)));
    if (n === 0) return "0 times";
    if (n === 1) return "once";
    if (n === 2) return "twice";
    return n + " times";
  }
  function speakFeetInches(totalInches) {
    const rounded = Math.max(0, Math.round(Number(totalInches) * 2) / 2);
    const ft = Math.floor(rounded / 12);
    const inch = round1Js(rounded - ft * 12);
    if (ft <= 0) return inch + (inch === 1 ? " inch" : " inches");
    const ftWord = ft === 1 ? "1 foot" : ft + " feet";
    if (inch === 0) return ftWord;
    return ftWord + " " + inch + (inch === 1 ? " inch" : " inches");
  }
  function compactFeetInches(totalInches) {
    const rounded = Math.max(0, Math.round(Number(totalInches) * 2) / 2);
    const ft = Math.floor(rounded / 12);
    const inch = round1Js(rounded - ft * 12);
    if (ft <= 0) return inch + " in";
    return inch === 0 ? ft + " ft" : ft + " ft " + inch + " in";
  }
  function cleanUnitLabel(unit, type) {
    if (type === "bmi") return "";
    const u = String(unit || "").trim();
    const low = u.toLowerCase();
    if (!u || low === "min" || low === "in" || low === "[in_i]") return "";
    if (low === "kcal" || low === "cal" || low === "kilocalories") return "calories";
    if (low === "lb" || low === "lbs" || low === "pounds") return "lbs";
    if (low === "mi" || low === "mile" || low === "miles") return "miles";
    if (low === "bpm" || low === "beats/min" || low === "beats/minute") return "beats/min";
    if (low === "breaths/min" || low === "breaths/minute") return "breaths/min";
    return u;
  }
  function fmtNum(v, unit, type) {
    if (v === undefined || v === null || !Number.isFinite(Number(v))) return "—";
    const n = Number(v);
    const low = String(unit || "").trim().toLowerCase();
    if (type === "height" || low === "in" || low === "[in_i]") {
      return compactFeetInches(n);
    }
    if (low === "min") {
      const total = Math.max(0, Math.round(n));
      if (total < 60) return total + " min";
      const h = Math.floor(total / 60);
      const m = total % 60;
      return m === 0 ? h + " hr" : h + " hr " + m + " min";
    }
    if (low === "steps" || low === "calories" || low === "kcal" || low === "floors") {
      return fmtInt(n);
    }
    if (low === "miles" || low === "mi" || type === "distance") {
      return String(n >= 10 ? round1Js(n) : round2Js(n));
    }
    return numFmt1 ? numFmt1.format(n) : String(round1Js(n));
  }
  function fmtSpokenReading(v, unit, type) {
    if (v === undefined || v === null || !Number.isFinite(Number(v))) return "—";
    const n = Number(v);
    const low = String(unit || "").trim().toLowerCase();
    if (type === "height" || low === "in" || low === "[in_i]") return speakFeetInches(n);
    if (low === "min") return speakMins(n);
    if (type === "weight" || low === "lbs" || low === "lb") return round1Js(n) + " pounds";
    if (type === "distance" || low === "miles" || low === "mi") {
      const mi = n >= 10 ? round1Js(n) : round2Js(n);
      return mi + (mi === 1 ? " mile" : " miles");
    }
    if (type === "body-temperature" || low === "°f") return round1Js(n) + " °F";
    if (type === "calories" || low === "calories" || low === "kcal") return fmtInt(n) + " calories";
    if (type === "steps" || low === "steps") return fmtInt(n) + " steps";
    if (type === "floors" || low === "floors") {
      const fl = Math.round(n);
      return fl + (fl === 1 ? " flight of stairs" : " flights of stairs");
    }
    if (type === "heart-rate" || type === "resting-heart-rate" || low === "bpm" || low === "beats/min") {
      return Math.round(n) + " beats a minute";
    }
    if (type === "respiratory-rate" || low === "breaths/min") {
      return round1Js(n) + " breaths a minute";
    }
    if (low === "%") return round1Js(n) + "%";
    const u = cleanUnitLabel(unit, type);
    return (numFmt1 ? numFmt1.format(n) : String(round1Js(n))) + (u ? " " + u : "");
  }
  function fmtFriendlyDate(ymd) {
    if (!ymd) return "—";
    const m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(String(ymd).trim());
    if (!m) return String(ymd);
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    if (Number.isNaN(d.getTime())) return String(ymd);
    return d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  }
  function fmtClockOnly(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return shortTimeFmt ? shortTimeFmt.format(d) : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function timeAgo(iso) {
    if (!iso) return "no check-ins yet";
    const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 60) return "just now";
    const m = Math.round(diffSec / 60);
    if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
    const h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
    return new Date(iso).toLocaleDateString();
  }

  function activityRingsSvg(steps, activeMin, cals) {
    const rings = [
      { pct: Math.min(1, (steps || 0) / 10000), r: 34, color: "#1f7a5c" },
      { pct: Math.min(1, (activeMin || 0) / 30), r: 25, color: "#65a30d" },
      { pct: Math.min(1, (cals || 0) / 2200), r: 16, color: "#d97706" },
    ];
    const parts = rings.map((rg) => {
      const c = 2 * Math.PI * rg.r;
      const off = c * (1 - Math.max(0.02, rg.pct));
      return '<circle cx="44" cy="44" r="' + rg.r + '" fill="none" stroke="var(--ring-track)" stroke-width="6"></circle>' +
        '<circle cx="44" cy="44" r="' + rg.r + '" fill="none" stroke="' + rg.color + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 44 44)"></circle>';
    }).join("");
    return '<svg width="88" height="88" viewBox="0 0 88 88" style="flex-shrink:0;">' + parts + '</svg>';
  }

  function hrAreaSvg(points) {
    if (!points || points.length === 0) return '<div class="empty" style="padding:14px 0 0;">No heartbeats logged from your watch yet today.</div>';
    const vals = points.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(max - min, 12);
    const w = 360, h = 82, pad = 6;
    const coords = vals.map((v, i) => {
      const x = pad + (vals.length === 1 ? (w - pad * 2) / 2 : (i / (vals.length - 1)) * (w - pad * 2));
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [x, y];
    });
    const linePts = coords.map((c) => c[0].toFixed(1) + "," + c[1].toFixed(1)).join(" ");
    const first = coords[0], last = coords[coords.length - 1];
    const areaPts = first[0].toFixed(1) + "," + (h - pad) + " " + linePts + " " + last[0].toFixed(1) + "," + (h - pad);
    return '<svg class="live-chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="hrGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#d94848" stop-opacity="0.30"/><stop offset="100%" stop-color="#d94848" stop-opacity="0.02"/></linearGradient></defs>' +
      '<polygon points="' + areaPts + '" fill="url(#hrGrad)"></polygon>' +
      '<polyline fill="none" stroke="#d94848" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + linePts + '"></polyline>' +
      '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4" fill="#ffffff" stroke="#d94848" stroke-width="2.5"></circle>' +
      '</svg>';
  }

  function hourlyStepsSvg(hourly) {
    if (!hourly || hourly.length === 0) return "";
    const max = Math.max(...hourly.map((h) => h.steps), 100);
    const w = 360, h = 82, pad = 4;
    const stepW = (w - pad * 2) / 24;
    const bars = hourly.map((item, i) => {
      const bh = item.steps > 0 ? Math.max(4, (item.steps / max) * (h - pad * 2)) : 3;
      const x = pad + i * stepW + 1.5;
      const y = h - pad - bh;
      const fill = item.steps > 0 ? "#1f7a5c" : "var(--ring-track)";
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(3, stepW - 3).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + fill + '" opacity="' + (item.steps > 0 ? "0.9" : "0.7") + '"><title>' + item.hour + ':00 — ' + fmtInt(item.steps) + ' steps</title></rect>';
    }).join("");
    return '<svg class="live-chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + bars + '</svg>';
  }

  function sparkSvg(daily, isBar, color) {
    if (!daily || daily.length === 0) return "";
    const vals = daily.map((d) => d.value);
    const max = Math.max(...vals, 1);
    const min = isBar ? 0 : Math.min(...vals);
    const span = Math.max(max - min, 1);
    const w = 240, h = 48, pad = 4;
    if (isBar || vals.length === 1) {
      const bw = Math.max(3, (w - pad * 2) / vals.length - 2);
      const rects = vals.map((v, i) => {
        const bh = vals.length === 1 ? (h - pad * 2) * 0.65 : Math.max(3, ((v - min) / span) * (h - pad * 2));
        const x = pad + i * ((w - pad * 2) / vals.length);
        const y = h - pad - bh;
        return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2.5" fill="' + color + '" opacity="0.85"><title>' + daily[i].date + ': ' + v + '</title></rect>';
      }).join("");
      return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + rects + "</svg>";
    }
    const coords = vals.map((v, i) => {
      const x = pad + (i / (vals.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return [x, y];
    });
    const pts = coords.map((c) => c[0].toFixed(1) + "," + c[1].toFixed(1)).join(" ");
    const first = coords[0], last = coords[coords.length - 1];
    const area = first[0].toFixed(1) + "," + (h - pad) + " " + pts + " " + last[0].toFixed(1) + "," + (h - pad);
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<polygon points="' + area + '" fill="' + color + '" opacity="0.14"></polygon>' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"></polyline></svg>';
  }

  function updatePills(syncStates) {
    const bySource = {};
    for (const s of syncStates || []) bySource[s.source] = s;
    const setPill = (id, label, state) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (state) {
        el.innerHTML = '<span class="dot ok"></span>' + esc(label) + ": " + esc(timeAgo(state.lastSyncAt));
      } else {
        el.innerHTML = '<span class="dot"></span>' + esc(label) + ": not connected yet";
      }
    };
    setPill("pill-google", "Google Health", bySource["google-health"]);
    setPill("pill-epic", "Epic / LiveWell", bySource["epic-fhir"]);
  }

  async function loadLive(mode) {
    const tz = new Date().getTimezoneOffset();
    const qs = (mode === "force" ? "&force=1" : mode === "fresh" ? "&fresh=1" : "") + profileQs("&");
    const res = await fetch(API_BASE + "/live?tzOffsetMinutes=" + encodeURIComponent(tz) + qs, { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();

    const hrEl = document.getElementById("live-hr");
    const hrSub = document.getElementById("live-hr-sub");
    const hrPills = document.getElementById("live-hr-pills");
    if (d.latestHeartRate) {
      hrEl.innerHTML = esc(d.latestHeartRate.value) + '<span>beats/min</span>';
      const hrClock = fmtClockOnly(d.latestHeartRate.timestamp);
      hrSub.textContent = "Your heart checked in " + timeAgo(d.latestHeartRate.timestamp) + (hrClock ? " (at " + hrClock + ")" : "");
    } else {
      hrEl.innerHTML = '—<span>beats/min</span>';
      hrSub.textContent = "Waiting for your watch to share a heartbeat.";
    }
    if (d.todayHeartRate && d.todayHeartRate.count > 0) {
      hrPills.innerHTML =
        '<span class="stat-pill num">Gentlest ' + d.todayHeartRate.min + '</span>' +
        '<span class="stat-pill num">Typical ' + d.todayHeartRate.avg + '</span>' +
        '<span class="stat-pill num">Fastest ' + d.todayHeartRate.max + '</span>';
    } else {
      hrPills.innerHTML = '<span class="stat-pill">Waiting for watch check-in today</span>';
    }
    document.getElementById("live-hr-chart").innerHTML = hrAreaSvg(d.todayHeartRate ? d.todayHeartRate.points : []);

    const stepsTotal = d.todaySteps ? d.todaySteps.total : 0;
    const stepsGoal = d.todaySteps ? d.todaySteps.goal : 10000;
    document.getElementById("live-steps").innerHTML = esc(fmtInt(stepsTotal)) + '<span>steps</span>';
    document.getElementById("live-steps-sub").textContent = Math.round((stepsTotal / Math.max(stepsGoal, 1)) * 100) + "% of your " + fmtInt(stepsGoal) + "-step daily goal";
    document.getElementById("live-steps-ring").innerHTML = activityRingsSvg(stepsTotal, d.todayActiveMinutes, d.todayCalories);
    document.getElementById("live-ring-legend").innerHTML =
      '<span><span class="ring-dot" style="background:#1f7a5c"></span>Steps: ' + Math.round((stepsTotal / Math.max(stepsGoal, 1)) * 100) + '% of daily goal</span>' +
      '<span><span class="ring-dot" style="background:#65a30d"></span>Active time: ' + (d.todayActiveMinutes ?? 0) + ' of 30 minutes</span>' +
      '<span><span class="ring-dot" style="background:#d97706"></span>Energy used: ' + fmtInt(d.todayCalories ?? 0) + ' calories</span>';
    document.getElementById("live-steps-chart").innerHTML = hourlyStepsSvg(d.todaySteps ? d.todaySteps.hourly : []);

    let sleepSub = "";
    if (d.latestSleep) {
      const subParts = [];
      if (typeof d.latestSleep.efficiencyPercent === "number") {
        subParts.push("Asleep " + d.latestSleep.efficiencyPercent + "% of bed time");
      }
      if (typeof d.latestSleep.fullAwakeningsCount === "number") {
        subParts.push(
          d.latestSleep.fullAwakeningsCount === 0
            ? "slept right through"
            : "woke up " + speakTimesJs(d.latestSleep.fullAwakeningsCount),
        );
      }
      sleepSub = subParts.join(" · ");
    }

    const minis = [
      { type: "active-minutes", label: "Active Time", val: d.todayActiveMinutes, unit: "min", color: "#4d7c0f" },
      { type: "calories", label: "Energy Used", val: d.todayCalories, unit: "calories", color: "#d97706" },
      { type: "floors", label: "Stairs Climbed", val: d.todayFloors, unit: "floors", color: "#65a30d" },
      { type: "resting-heart-rate", label: "Resting Heart", val: d.latestRestingHr ? d.latestRestingHr.value : null, unit: "beats/min", color: "#d94848" },
      { type: "spo2", label: "Blood Oxygen", val: d.latestSpo2 ? d.latestSpo2.value : null, unit: "%", color: "#0f766e" },
      {
        type: "sleep",
        label: "Last Sleep",
        val: d.latestSleep ? d.latestSleep.value : null,
        unit: "min",
        color: "#7c5cbf",
        sub: sleepSub,
      },
    ];
    document.getElementById("live-mini-row").innerHTML = minis.map((m) => {
      const txt = m.val === null || m.val === undefined ? "—" : fmtNum(m.val, m.unit, m.type);
      const u = m.val === null || m.val === undefined ? "" : cleanUnitLabel(m.unit, m.type);
      const subHtml = m.sub ? '<div style="font-size:11px;color:var(--muted);margin-top:4px">' + esc(m.sub) + '</div>' : "";
      return '<div class="mini-card clickable" tabindex="0" role="button" aria-label="Inspect ' + esc(m.label) + ' details" data-detail-type="' + esc(m.type) + '" data-detail-title="' + esc(m.label) + '"><div class="mini-head"><span class="mini-label">' + esc(m.label) + '</span><span style="width:8px;height:8px;border-radius:50%;background:' + m.color + '"></span></div>' +
        '<div class="mini-val num">' + esc(txt) + (u ? '<span>' + esc(u) + '</span>' : '') + '</div>' + subHtml + '</div>';
    }).join("");

    const upd = document.getElementById("live-updated");
    if (upd) upd.textContent = d.lastSyncAt ? "Updated " + timeAgo(d.lastSyncAt) + " · Tap Refresh Live anytime" : "Not connected yet";
  }

  async function loadOverview() {
    const res = await fetch(API_BASE + "/overview?days=" + currentDays + profileQs("&"), { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    const grid = document.getElementById("google-grid");
    const empty = document.getElementById("google-empty");
    if (!data.metrics || data.metrics.length === 0) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    grid.innerHTML = data.metrics.map((m) => {
      const isBar = m.aggregation === "daily-sum";
      const color = COLOR_BY_TYPE[m.type] || "#1f7a5c";
      const valText = fmtNum(m.latestValue, m.unit, m.type);
      const unitLabel = cleanUnitLabel(m.unit, m.type);
      return '<div class="card clickable" tabindex="0" role="button" aria-label="Inspect ' + esc(m.label) + ' historical details" data-detail-type="' + esc(m.type) + '" data-detail-title="' + esc(m.label) + '">' +
        '<div class="card-head"><span class="card-title"><span style="width:7px;height:7px;border-radius:50%;background:' + color + '"></span>' + esc(m.label) + '</span><span class="inspect-hint">See story →</span></div>' +
        '<div class="card-val num">' + esc(valText) + (unitLabel ? '<span>' + esc(unitLabel) + '</span>' : '') + '</div>' +
        '<div class="card-stats num"><span>Typical ' + esc(fmtNum(m.average, m.unit, m.type)) + '</span><span>Low ' + esc(fmtNum(m.min, m.unit, m.type)) + '</span><span>High ' + esc(fmtNum(m.max, m.unit, m.type)) + '</span></div>' +
        sparkSvg(m.daily, isBar, color) +
      '</div>';
    }).join("");
  }

  async function loadRecords() {
    const res = await fetch(API_BASE + "/records" + profileQs("?"), { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    updatePills(data.syncStates);
    renderChart(data.records);
  }

  function formatClinicalVitalFriendly(v) {
    if (v.type === "blood-pressure" && v.components && v.components.length >= 2) {
      const sys = v.components.find((c) => /systolic/i.test(c.label)) || v.components[0];
      const dia = v.components.find((c) => /diastolic/i.test(c.label)) || v.components[1];
      return Math.round(sys.value) + " over " + Math.round(dia.value) + " (" + Math.round(sys.value) + " squeezing, " + Math.round(dia.value) + " resting)";
    }
    if (v.components && v.components.length) {
      return v.components.map((c) => c.label + ": " + fmtSpokenReading(c.value, c.unit, v.type)).join(" · ");
    }
    return fmtSpokenReading(v.value, v.unit, v.type);
  }

  function renderChart(r) {
    const ab = document.getElementById("allergy-banner");
    if (r.allergies && r.allergies.length > 0) {
      ab.classList.remove("hidden");
      ab.innerHTML = "<strong>Allergies to watch out for:</strong> " + r.allergies.map((a) => esc(a.substance) + (a.criticality ? " (" + esc(a.criticality) + " sensitivity)" : "")).join(" · ");
    } else {
      ab.classList.add("hidden");
    }

    const demo = document.getElementById("patient-demographics");
    if (r.patient) {
      const genderWord = r.patient.gender ? r.patient.gender.charAt(0).toUpperCase() + r.patient.gender.slice(1) : "";
      demo.innerHTML = "<strong>" + esc(r.patient.name || "Patient") + "</strong>" +
        (r.patient.birthDate ? " · Born " + esc(fmtFriendlyDate(r.patient.birthDate)) : "") +
        (genderWord ? " · " + esc(genderWord) : "");
    } else {
      demo.textContent = "No Epic / LiveWell patient chart connected yet.";
    }

    const medsEl = document.getElementById("meds-wrap");
    if (!r.medications || r.medications.length === 0) {
      medsEl.innerHTML = '<div class="empty">No medicines listed on this chart yet.</div>';
    } else {
      medsEl.innerHTML = "<table><thead><tr><th>Medicine</th><th>How Often</th><th>Status</th><th>Doctor</th></tr></thead><tbody>" +
        r.medications.map((m) => "<tr><td><strong>" + esc(m.name) + "</strong></td><td>" + esc([m.dose, m.frequency].filter(Boolean).join(" · ") || "—") + '</td><td><span class="badge ' + (m.status === "active" ? "active" : "") + '">' + esc(m.status) + "</span></td><td>" + esc(m.prescriber || "—") + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const condsEl = document.getElementById("conds-wrap");
    if (!r.conditions || r.conditions.length === 0) {
      condsEl.innerHTML = '<div class="empty">No health conditions listed on this chart yet.</div>';
    } else {
      condsEl.innerHTML = "<table><thead><tr><th>Health Note / Condition</th><th>Status</th><th>First Noted</th></tr></thead><tbody>" +
        r.conditions.map((c) => "<tr><td><strong>" + esc(c.display) + '</strong></td><td><span class="badge ' + (c.clinicalStatus === "active" ? "active" : "") + '">' + esc(c.clinicalStatus || "—") + "</span></td><td>" + esc(fmtFriendlyDate(c.onsetDate || c.recordedDate)) + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const epicVitals = (r.vitals || []).filter((v) => v.attribution && v.attribution.source === "epic-fhir").slice(0, 40);
    const evEl = document.getElementById("epic-vitals-wrap");
    if (epicVitals.length === 0) {
      evEl.innerHTML = '<div class="empty">No doctor-office measurements saved yet.</div>';
    } else {
      evEl.innerHTML = "<table><thead><tr><th>Checkup Measurement</th><th>Reading (US Units)</th><th>Day Checked</th></tr></thead><tbody>" +
        epicVitals.map((v) => {
          const val = formatClinicalVitalFriendly(v);
          return "<tr><td>" + esc(v.label) + "</td><td><strong>" + esc(val.trim()) + "</strong></td><td>" + esc(fmtFriendlyDate((v.effectiveDate || "").slice(0, 10))) + "</td></tr>";
        }).join("") +
        "</tbody></table>";
    }

    const immEl = document.getElementById("imm-wrap");
    if (!r.immunizations || r.immunizations.length === 0) {
      immEl.innerHTML = '<div class="empty">No vaccines listed on this chart yet.</div>';
    } else {
      immEl.innerHTML = "<table><thead><tr><th>Vaccine</th><th>Day Given</th><th>Status</th></tr></thead><tbody>" +
        r.immunizations.map((i) => "<tr><td>" + esc(i.vaccine) + "</td><td>" + esc(fmtFriendlyDate(i.occurrenceDate)) + "</td><td>" + esc(i.status) + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const notesEl = document.getElementById("notes-wrap");
    if (!r.notes || r.notes.length === 0) {
      notesEl.innerHTML = '<div class="empty">No doctor visit notes saved yet.</div>';
    } else {
      const sortedNotes = [...r.notes].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
      notesEl.innerHTML = sortedNotes.map((n, idx) => {
        const cls = idx >= 6 ? "note-box deferred" : "note-box";
        const header =
          "<div><strong>" + esc(n.title) + "</strong> · " + esc(fmtFriendlyDate((n.date || "").slice(0, 10))) +
          (n.authors && n.authors.length ? " · " + esc(n.authors.join(", ")) : "") + "</div>";
        if (!n.text) {
          return '<div class="' + cls + '">' + header + '<div class="empty">Visit title saved from your clinic chart.</div></div>';
        }
        if (n.text.length <= 360) {
          return '<div class="' + cls + '">' + header + '<div class="note-text">' + esc(n.text) + "</div></div>";
        }
        const preview = n.text.slice(0, 140).replace(/\\s+/g, " ").trim() + "…";
        const openAttr = idx < 2 ? " open" : "";
        return (
          '<div class="' + cls + '">' + header +
          '<details class="note-disclosure"' + openAttr + ">" +
          "<summary>" + esc(preview) + "</summary>" +
          '<div class="note-text">' + esc(n.text) + "</div>" +
          "</details></div>"
        );
      }).join("");
    }
  }

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.tab;
      ["google", "chart", "search", "agents", "access", "tutorial"].forEach((t) => {
        const el = document.getElementById("view-" + t);
        if (el) el.classList.toggle("hidden", t !== target);
      });
      if (target === "access" && currentViewer && currentViewer.role === "master" && !IS_DEMO) {
        void loadAdminAccess();
      }
    });
  });

  document.querySelectorAll("#overview-range-group .range-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#overview-range-group .range-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const nextDays = Number(btn.dataset.days);
      if (Number.isFinite(nextDays) && nextDays > 0) {
        currentDays = nextDays;
        loadOverview();
      }
    });
  });

  document.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const txt = btn.dataset.copy || "";
      try {
        await navigator.clipboard.writeText(txt);
        const orig = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => { btn.textContent = orig; }, 1600);
      } catch {
        btn.textContent = "Select & Copy";
      }
    });
  });

  const searchInput = document.getElementById("search-input");
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    const out = document.getElementById("search-results");
    if (q.length < 2) {
      out.innerHTML = "Type at least 2 characters to search your encrypted health cache.";
      return;
    }
    searchTimer = setTimeout(async () => {
      const res = await fetch(API_BASE + "/search?q=" + encodeURIComponent(q) + profileQs("&"), { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.items || data.items.length === 0) {
        out.innerHTML = "No matches found.";
        return;
      }
      out.innerHTML = "<table><thead><tr><th>Category</th><th>Match</th><th>Snippet</th></tr></thead><tbody>" +
        data.items.map((h) => '<tr><td><span class="badge">' + esc(h.category) + "</span></td><td><strong>" + esc(h.title) + "</strong></td><td>" + esc(h.snippet) + "</td></tr>").join("") +
        "</tbody></table>";
    }, 180);
  });

  const liveSyncBtn = document.getElementById("btn-live-sync");
  liveSyncBtn.addEventListener("click", async () => {
    const status = document.getElementById("sync-status");
    liveSyncBtn.disabled = true;
    status.textContent = "Checking your watch...";
    try {
      await loadLive("force");
      await Promise.all([loadOverview(), loadRecords()]);
      status.textContent = "All caught up!";
      setTimeout(() => { status.textContent = ""; }, 3000);
    } catch {
      status.textContent = "Refresh failed";
    } finally {
      liveSyncBtn.disabled = false;
    }
  });

  const syncBtn = document.getElementById("btn-sync");
  syncBtn.addEventListener("click", async () => {
    const status = document.getElementById("sync-status");
    syncBtn.disabled = true;
    status.textContent = "Refreshing records...";
    try {
      const res = await fetch(API_BASE + "/sync" + profileQs("?"), { method: "POST", cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        status.textContent = data.error || "Sync unavailable";
      } else {
        const okCount = (data.summaries || []).filter((s) => s.ok).length;
        status.textContent = okCount === 1 ? "Updated 1 connected source." : "Updated " + okCount + " connected sources.";
        await Promise.all([loadLive(), loadOverview(), loadRecords()]);
      }
    } catch {
      status.textContent = "Sync failed";
    } finally {
      syncBtn.disabled = false;
    }
  });

  /* Granular Detail Modal (native top-layer <dialog> — click any Heart Rate, Steps, Sleep, Exercise, or Trend card) */
  const detailDialog = document.getElementById("detail-modal");
  const modalTitle = document.getElementById("detail-modal-title");
  const modalSub = document.getElementById("detail-modal-sub");
  const modalBody = document.getElementById("detail-modal-body");
  let activeDetailType = null;
  let activeDetailHours = 24;
  let detailReqSeq = 0;
  let detailAbort = null;

  function fmtTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return detailTimeFmt ? detailTimeFmt.format(d) : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function renderSleepDetails(items) {
    if (!items || items.length === 0) {
      return '<div class="empty">No nights of sleep were logged in this time window. Tap <strong>7d</strong> or <strong>30d</strong> above to see recent nights.</div>';
    }
    const cardsHtml = items.map((s) => {
      const det = s.details || {};
      const st = det.stageMinutes || {};
      const awake = Number(st.awake ?? st.AWAKE ?? 0);
      const rem = Number(st.rem ?? st.REM ?? 0);
      const light = Number(st.light ?? st.LIGHT ?? 0);
      const deep = Number(st.deep ?? st.DEEP ?? 0);
      const restless = Number(st.restless ?? st.RESTLESS ?? 0);
      const totalStages = awake + rem + light + deep + restless;
      const pct = (v) => totalStages > 0 ? Math.round((v / totalStages) * 100) : 0;
      const minutesAsleep = typeof det.minutesAsleep === "number" ? det.minutesAsleep : Number(s.value || 0);
      const minutesInBed = typeof det.minutesInBed === "number"
        ? det.minutesInBed
        : (typeof det.minutesInSleepPeriod === "number" ? det.minutesInSleepPeriod : null);
      const minutesAwake = typeof det.minutesAwake === "number" ? det.minutesAwake : awake;
      const eff = typeof det.sleepEfficiencyPercent === "number"
        ? det.sleepEfficiencyPercent
        : (minutesInBed && minutesInBed > 0 && minutesAsleep > 0
          ? Math.max(0, Math.min(100, Math.round((minutesAsleep / minutesInBed) * 100)))
          : null);
      const fullAwakenings = typeof det.fullAwakeningsCount === "number"
        ? det.fullAwakeningsCount
        : (typeof det.awakeCount === "number" ? det.awakeCount : 0);
      const shortAwakeningsCount = typeof det.shortAwakeningsCount === "number" ? det.shortAwakeningsCount : 0;
      const shortAwakeningsMin = typeof det.shortAwakeningsMinutes === "number" ? det.shortAwakeningsMinutes : 0;
      const timeToRestorative = typeof det.timeToFirstDeepOrRemMinutes === "number" ? det.timeToFirstDeepOrRemMinutes : null;
      const fallAsleepMin = typeof det.minutesToFallAsleep === "number" && det.minutesToFallAsleep > 0 ? det.minutesToFallAsleep : null;
      const awakeMoments = Array.isArray(det.stages)
        ? det.stages
            .filter((x) => x.type === "AWAKE" && Number(x.minutes || 0) > 0)
            .slice(0, 6)
            .map((x) => "around " + fmtClockOnly(x.startTime) + " for " + speakMins(x.minutes))
        : [];

      let p1 = minutesInBed
        ? "You climbed into bed for <strong>" + esc(speakMins(minutesInBed)) + "</strong> and slept for <strong>" + esc(speakMins(minutesAsleep)) + "</strong>" +
          (eff !== null ? "—so you were fast asleep for <strong>" + esc(eff) + "%</strong> of your time in bed." : ".")
        : "You slept for <strong>" + esc(speakMins(minutesAsleep)) + "</strong>.";
      if (fallAsleepMin !== null) {
        p1 += " It took you about <strong>" + esc(speakMins(fallAsleepMin)) + "</strong> to drift off to sleep.";
      }

      let p2 = "";
      if (totalStages > 0) {
        p2 = "While you slept, your body got <strong>" + esc(speakMins(deep)) + "</strong> of deep body-fixing sleep, <strong>" +
          esc(speakMins(rem)) + "</strong> of dreaming sleep, and <strong>" + esc(speakMins(light)) + "</strong> of cozy light sleep.";
        if (timeToRestorative !== null && timeToRestorative > 0) {
          p2 += " You settled into your first deep or dreaming sleep after about <strong>" + esc(speakMins(timeToRestorative)) + "</strong>.";
        }
      }

      let p3 = "";
      if (minutesAwake > 0 || fullAwakenings > 0) {
        if (fullAwakenings === 0) {
          p3 = "You slept right through the night without waking up all the way, with only about <strong>" + esc(speakMins(minutesAwake)) + "</strong> of brief wiggle-and-turn moments.";
        } else {
          p3 = "During the night, you were awake for <strong>" + esc(speakMins(minutesAwake)) + "</strong> altogether and woke up all the way <strong>" + esc(speakTimesJs(fullAwakenings)) + "</strong>" +
            (awakeMoments.length > 0 ? " (" + esc(awakeMoments.join(", and ")) + ")" : "");
          if (shortAwakeningsCount > 0) {
            p3 += ", plus <strong>" + esc(shortAwakeningsCount) + "</strong> tiny toss-and-turn moments" +
              (shortAwakeningsMin > 0 ? " (about " + esc(speakMins(shortAwakeningsMin)) + " in all)" : "") +
              " that are totally normal and too quick to remember.";
          } else {
            p3 += ".";
          }
        }
      }

      const storyHtml =
        '<div class="doctor-story">' +
          "<p>" + p1 + "</p>" +
          (p2 ? "<p>" + p2 + "</p>" : "") +
          (p3 ? "<p>" + p3 + "</p>" : "") +
        "</div>";

      const barHtml = totalStages > 0
        ? '<div class="stage-bar">' +
            '<div style="width:' + pct(deep) + '%;background:#0f766e" title="Deep body-fixing sleep: ' + esc(speakMins(deep)) + '"></div>' +
            '<div style="width:' + pct(light) + '%;background:#1f7a5c" title="Cozy light sleep: ' + esc(speakMins(light)) + '"></div>' +
            '<div style="width:' + pct(rem) + '%;background:#7c5cbf" title="Dreaming sleep: ' + esc(speakMins(rem)) + '"></div>' +
            (restless > 0 ? '<div style="width:' + pct(restless) + '%;background:#d97706" title="Restless time: ' + esc(speakMins(restless)) + '"></div>' : "") +
            '<div style="width:' + pct(awake) + '%;background:#d94848" title="Awake in bed: ' + esc(speakMins(awake)) + '"></div>' +
          "</div>" +
          '<div class="stage-legend">' +
            '<span class="stage-chip"><span class="stage-dot" style="background:#0f766e"></span>Deep recharging sleep: <strong>' + esc(speakMins(deep)) + "</strong></span>" +
            '<span class="stage-chip"><span class="stage-dot" style="background:#1f7a5c"></span>Cozy light sleep: <strong>' + esc(speakMins(light)) + "</strong></span>" +
            '<span class="stage-chip"><span class="stage-dot" style="background:#7c5cbf"></span>Dreaming sleep: <strong>' + esc(speakMins(rem)) + "</strong></span>" +
            (restless > 0 ? '<span class="stage-chip"><span class="stage-dot" style="background:#d97706"></span>Wiggly restless time: <strong>' + esc(speakMins(restless)) + "</strong></span>" : "") +
            '<span class="stage-chip"><span class="stage-dot" style="background:#d94848"></span>Awake in bed: <strong>' + esc(speakMins(minutesAwake)) + "</strong></span>" +
          "</div>"
        : '<div class="empty" style="padding:4px 0 0;">Your watch only saved total sleep time for this night (tap Full Sync to check for sleep stages).</div>';

      const devHtml = typeof det.sourceDevice === "string" && det.sourceDevice
        ? '<div class="device-caption">Shared by your ' + esc(det.sourceDevice) + "</div>"
        : "";

      const badgeTxt = speakMins(minutesAsleep) + " asleep";
      return '<div class="session-card">' +
        '<div class="session-top"><strong>' + esc(fmtTime(det.bedtime || s.effectiveDate)) + " to " + esc(fmtTime(det.wakeTime || s.effectiveEnd)) + "</strong>" +
        '<span class="badge active">' + esc(badgeTxt) + "</span></div>" +
        storyHtml +
        barHtml +
        devHtml +
      "</div>";
    }).join("");
    const friendlyNoteHtml = '<div style="margin-top:10px;padding:11px 13px;border-radius:12px;background:var(--surface-2);font-size:12.5px;color:var(--muted);line-height:1.55">' +
      "<strong>Friendly note about sleep scores:</strong> Your watch shares all of your real sleep times, dreaming stages, and wake-ups above. Fitbit&#39;s single 0-to-100 game score stays inside the Fitbit phone app." +
    "</div>";
    return cardsHtml + friendlyNoteHtml;
  }

  function renderExerciseDetails(items) {
    if (!items || items.length === 0) {
      return '<div class="empty">No workouts were logged in this time window. Tap <strong>7d</strong> or <strong>30d</strong> above to see recent workouts.</div>';
    }
    return items.map((w) => {
      const det = w.details || {};
      const cleanName = String(w.label || "Workout").replace(/^Exercise\\s*\\((.+)\\)$/i, "$1");
      const titleName = cleanName.charAt(0).toUpperCase() + cleanName.slice(1);
      const miles = typeof det.distanceMiles === "number"
        ? det.distanceMiles
        : (typeof det.distanceMeters === "number" ? round2Js(det.distanceMeters / 1609.344) : null);
      const avgHr = typeof det.avgHeartRate === "number" ? det.avgHeartRate : (typeof det.averageHeartRateBpm === "number" ? det.averageHeartRateBpm : null);
      const maxHr = typeof det.maxHeartRate === "number" ? det.maxHeartRate : (typeof det.maxHeartRateBpm === "number" ? det.maxHeartRateBpm : null);

      let story = "You did <strong>" + esc(titleName) + "</strong> for <strong>" + esc(speakMins(w.value)) + "</strong>";
      if (miles && miles > 0) {
        story += ", going <strong>" + esc(miles) + (miles === 1 ? " mile" : " miles") + "</strong>";
      }
      if (typeof det.steps === "number" && det.steps > 0) {
        story += " (about <strong>" + esc(fmtInt(det.steps)) + " steps</strong>)";
      }
      if (typeof det.caloriesKcal === "number" && det.caloriesKcal > 0) {
        story += " and using <strong>" + esc(fmtInt(det.caloriesKcal)) + " calories</strong> of energy";
      }
      story += ".";
      if (avgHr !== null) {
        story += " Your heart beat around <strong>" + esc(Math.round(avgHr)) + " beats a minute</strong> on average" +
          (maxHr !== null ? " and reached <strong>" + esc(Math.round(maxHr)) + " beats a minute</strong> at your fastest push." : ".");
      }

      const chips = [
        '<span class="stage-chip">Moved for <strong>' + esc(speakMins(w.value)) + "</strong></span>",
        miles && miles > 0 ? '<span class="stage-chip">Went <strong>' + esc(miles) + (miles === 1 ? " mile" : " miles") + "</strong></span>" : "",
        typeof det.caloriesKcal === "number" ? '<span class="stage-chip">Used <strong>' + esc(fmtInt(det.caloriesKcal)) + " calories</strong></span>" : "",
        typeof det.steps === "number" ? '<span class="stage-chip">Took <strong>' + esc(fmtInt(det.steps)) + " steps</strong></span>" : "",
        avgHr !== null ? '<span class="stage-chip">Heart averaged <strong>' + esc(Math.round(avgHr)) + " beats a minute</strong></span>" : "",
      ].filter(Boolean).join("");

      const devHtml = typeof det.sourceDevice === "string" && det.sourceDevice
        ? '<div class="device-caption">Shared by your ' + esc(det.sourceDevice) + "</div>"
        : "";

      return '<div class="session-card">' +
        '<div class="session-top"><strong>' + esc(titleName) + '</strong><span class="card-date">' + esc(fmtTime(w.effectiveDate)) + (w.effectiveEnd ? " to " + esc(fmtTime(w.effectiveEnd)) : "") + "</span></div>" +
        '<div class="doctor-story"><p>' + story + "</p></div>" +
        '<div class="stage-legend">' + chips + "</div>" +
        devHtml +
      "</div>";
    }).join("");
  }

  function buildGenericDoctorStory(type, stats, totalCount, unit) {
    if (!stats || !stats.count) return "";
    const avg = stats.avg, min = stats.min, max = stats.max;
    let text = "";
    switch (type) {
      case "heart-rate":
        text = "Your heart pumps blood all through your body like a steady little drum. Across these " + esc(fmtInt(totalCount)) +
          " check-ins, your heart beat around <strong>" + esc(Math.round(avg)) + " times a minute</strong> on average—resting as gently as <strong>" +
          esc(Math.round(min)) + " times a minute</strong> and reaching <strong>" + esc(Math.round(max)) + " times a minute</strong> when you were active.";
        break;
      case "resting-heart-rate":
        text = "When you are sitting or sleeping quietly, your heart beats around <strong>" + esc(Math.round(avg)) + " times a minute</strong> (between <strong>" +
          esc(Math.round(min)) + "</strong> and <strong>" + esc(Math.round(max)) + " times a minute</strong>). A calm, steady pace means your heart doesn&#39;t have to work too hard while you rest.";
        break;
      case "spo2":
        text = "Your blood oxygen averaged <strong>" + esc(round1Js(avg)) + "%</strong> (between <strong>" + esc(round1Js(min)) + "%</strong> and <strong>" + esc(round1Js(max)) +
          "%</strong>). That tells us how full of fresh air your blood is as it travels from your lungs to your muscles and brain.";
        break;
      case "steps":
        text = "Every step helps keep your legs and heart strong! In this window, you averaged <strong>" + esc(fmtInt(avg)) +
          " steps</strong> per check-in, reaching up to <strong>" + esc(fmtInt(max)) + " steps</strong> on your busiest stretch.";
        break;
      case "distance":
        text = "You traveled about <strong>" + esc(round2Js(avg)) + " miles</strong> on average per check-in here, going up to <strong>" + esc(round2Js(max)) + " miles</strong> on your longest stretch.";
        break;
      case "weight":
        text = "Your scale logged an average of <strong>" + esc(round1Js(avg)) + " pounds</strong> in this window (between <strong>" + esc(round1Js(min)) + "</strong> and <strong>" + esc(round1Js(max)) + " pounds</strong>).";
        break;
      case "calories":
        text = "Calories count how much fuel your body uses to think, breathe, and play—averaging about <strong>" + esc(fmtInt(avg)) + " calories</strong> per day here (up to <strong>" + esc(fmtInt(max)) + " calories</strong>).";
        break;
      case "active-minutes":
        text = "You spent about <strong>" + esc(speakMins(avg)) + "</strong> on average moving briskly enough to give your heart a healthy workout (up to <strong>" + esc(speakMins(max)) + "</strong>).";
        break;
      case "floors":
        text = "You climbed about <strong>" + esc(Math.round(avg)) + " flights of stairs</strong> on average (up to <strong>" + esc(Math.round(max)) + " flights</strong>).";
        break;
      case "respiratory-rate":
        text = "While resting quietly, you took about <strong>" + esc(round1Js(avg)) + " breaths a minute</strong> (between <strong>" + esc(round1Js(min)) + "</strong> and <strong>" + esc(round1Js(max)) + " breaths a minute</strong>).";
        break;
      case "hrv":
        text = "Heart-rate bounce measures the tiny natural pauses between heartbeats—averaging <strong>" + esc(round1Js(avg)) + " milliseconds</strong> here. Comfortable pauses usually mean your body is resting and recharging well.";
        break;
      default:
        text = "Across this window, your readings averaged <strong>" + esc(fmtSpokenReading(avg, unit, type)) + "</strong> (ranging from <strong>" +
          esc(fmtSpokenReading(min, unit, type)) + "</strong> to <strong>" + esc(fmtSpokenReading(max, unit, type)) + "</strong>).";
    }
    return '<div class="doctor-story" style="margin-top:0;margin-bottom:14px"><p>' + text + "</p></div>";
  }

  function renderGenericDetails(data) {
    const stats = data.stats || {};
    const sampleUnit = data.items && data.items[0] ? data.items[0].unit : "";
    const storyHtml = buildGenericDoctorStory(data.type, stats, data.totalMatching || 0, sampleUnit);
    if (data.buckets && data.buckets.length > 0) {
      const isSteps = data.type === "steps";
      const rows = data.buckets.slice().reverse().slice(0, 60).map((b) =>
        "<tr><td>" + esc(fmtTime(b.start)) + '</td><td class="num"><strong>' +
        esc(isSteps ? fmtInt(b.sum) + " steps" : Math.round(b.avg) + " beats a minute") +
        '</strong></td><td class="num">' +
        esc(isSteps ? fmtInt(b.min) + " to " + fmtInt(b.max) + " steps" : Math.round(b.min) + " to " + Math.round(b.max) + " beats/min") +
        '</td><td class="num">' + esc(b.count === 1 ? "1 check-in" : fmtInt(b.count) + " check-ins") + "</td></tr>"
      ).join("");
      return storyHtml +
        "<table><thead><tr><th>When</th><th>" + (isSteps ? "Steps Taken" : "Typical Heartbeat") + "</th><th>Lowest to Highest</th><th>Watch Check-Ins</th></tr></thead><tbody>" + rows + "</tbody></table>";
    }
    if (!data.items || data.items.length === 0) {
      return '<div class="empty">No check-ins were found in this time window. Tap <strong>7d</strong> or <strong>30d</strong> above to look further back.</div>';
    }
    const rows = data.items.slice(0, 80).map((it) =>
      "<tr><td>" + esc(fmtTime(it.effectiveDate)) + '</td><td class="num"><strong>' + esc(fmtSpokenReading(it.value, it.unit, it.type || data.type)) + "</strong></td><td>" + esc(it.label) + "</td></tr>"
    ).join("");
    return storyHtml + "<table><thead><tr><th>When</th><th>Reading</th><th>What Was Checked</th></tr></thead><tbody>" + rows + "</tbody></table>";
  }

  function describeDetailSubtitle(type, count, hours) {
    const win = hours >= 48 ? "the last " + Math.round(hours / 24) + " days" : "the last " + hours + " hours";
    if (!count) return "No check-ins logged in " + win;
    if (type === "sleep") return "Showing " + (count === 1 ? "1 night of sleep" : fmtInt(count) + " nights of sleep") + " from " + win;
    if (type === "exercise") return "Showing " + (count === 1 ? "1 workout" : fmtInt(count) + " workouts") + " from " + win;
    return "Showing " + (count === 1 ? "1 check-in" : fmtInt(count) + " check-ins") + " from " + win;
  }

  async function loadDetailData() {
    if (!activeDetailType) return;
    const reqId = ++detailReqSeq;
    if (detailAbort) {
      try { detailAbort.abort(); } catch {}
    }
    detailAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
    modalBody.scrollTop = 0;
    modalBody.innerHTML = '<div class="empty">Opening your story...</div>';
    const bucket = activeDetailType === "heart-rate" || activeDetailType === "steps"
      ? (activeDetailHours <= 2 ? 5 : activeDetailHours <= 24 ? 15 : activeDetailHours <= 168 ? 60 : 1440)
      : undefined;
    const qs = "type=" + encodeURIComponent(activeDetailType) + "&hours=" + activeDetailHours + (bucket ? "&bucketMinutes=" + bucket : "") + profileQs("&");
    let res;
    try {
      res = await fetch(API_BASE + "/detail?" + qs, {
        cache: "no-store",
        signal: detailAbort ? detailAbort.signal : undefined,
      });
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (reqId === detailReqSeq) modalBody.innerHTML = '<div class="empty">Could not load these readings right now.</div>';
      return;
    }
    if (reqId !== detailReqSeq) return;
    if (!res.ok) {
      modalBody.innerHTML = '<div class="empty">Could not load these readings right now.</div>';
      return;
    }
    const data = await res.json();
    if (reqId !== detailReqSeq) return;
    modalSub.textContent = describeDetailSubtitle(activeDetailType, data.totalMatching || 0, activeDetailHours);
    if (activeDetailType === "sleep") modalBody.innerHTML = renderSleepDetails(data.items);
    else if (activeDetailType === "exercise") modalBody.innerHTML = renderExerciseDetails(data.items);
    else modalBody.innerHTML = renderGenericDetails(data);
    modalBody.scrollTop = 0;
  }

  function closeDetailModal() {
    if (detailAbort) {
      try { detailAbort.abort(); } catch {}
      detailAbort = null;
    }
    if (detailDialog && detailDialog.open) detailDialog.close();
  }

  function openDetailModal(type, title) {
    activeDetailType = type;
    activeDetailHours = (type === "sleep" || type === "exercise" || type === "resting-heart-rate" || type === "respiratory-rate") ? 168 : 24;
    modalTitle.textContent = title || type;
    document.querySelectorAll("#detail-range-group .range-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.dhours) === activeDetailHours);
    });
    if (detailDialog && !detailDialog.open) {
      detailDialog.showModal();
      const closeBtn = document.getElementById("detail-modal-close");
      if (closeBtn) closeBtn.focus();
    }
    void loadDetailData();
  }

  document.addEventListener("click", (e) => {
    const target = e.target instanceof Element ? e.target : null;
    const card = target ? target.closest("[data-detail-type]") : null;
    if (card) {
      openDetailModal(card.dataset.detailType, card.dataset.detailTitle);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const target = e.target instanceof Element ? e.target : null;
    if (!target || target.tagName === "BUTTON" || target.tagName === "TEXTAREA" || target.tagName === "INPUT") return;
    const card = target.closest("[data-detail-type]");
    if (card) {
      e.preventDefault();
      openDetailModal(card.dataset.detailType, card.dataset.detailTitle);
    }
  });
  document.querySelectorAll("#detail-range-group .range-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#detail-range-group .range-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeDetailHours = Number(btn.dataset.dhours);
      void loadDetailData();
    });
  });
  document.getElementById("detail-modal-close").addEventListener("click", closeDetailModal);
  if (detailDialog) {
    const isOutsideDialog = (e) => {
      const r = detailDialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    detailDialog.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutsideDialog(e);
    });
    detailDialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutsideDialog(e)) closeDetailModal();
      pressedOutside = false;
    });
  }

  /* Marlow — Floating River-Otter Health Guide Controller (Text + Gemini Live Voice WebRTC) */
  const marlowLauncher = document.getElementById("marlow-launcher");
  const marlowLauncherSub = document.getElementById("marlow-launcher-sub");
  const marlowDrawer = document.getElementById("marlow-drawer");
  const marlowCloseBtn = document.getElementById("marlow-close-btn");
  const marlowResetBtn = document.getElementById("marlow-reset-btn");
  const marlowSizeBtn = document.getElementById("marlow-size-btn");
  const marlowScopeLine = document.getElementById("marlow-scope-line");
  const marlowProfilesEl = document.getElementById("marlow-profiles");
  const marlowMessagesEl = document.getElementById("marlow-messages");
  const marlowChipsEl = document.getElementById("marlow-chips");
  const marlowForm = document.getElementById("marlow-form");
  const marlowInput = document.getElementById("marlow-input");
  const marlowSendBtn = document.getElementById("marlow-send");
  const marlowHeaderAvatar = document.getElementById("marlow-header-avatar");
  const marlowVoiceBar = document.getElementById("marlow-voice-bar");
  const marlowVoiceBtn = document.getElementById("marlow-voice-btn");
  const marlowVoiceBtnLabel = document.getElementById("marlow-voice-btn-label");
  const marlowMuteBtn = document.getElementById("marlow-mute-btn");
  const marlowVoiceSelect = document.getElementById("marlow-voice-select");
  const marlowVoiceWave = document.getElementById("marlow-voice-wave");
  const marlowVoiceStatus = document.getElementById("marlow-voice-status");
  const marlowVoiceAudio = document.getElementById("marlow-voice-audio");

  const marlowThreads = Object.create(null);
  const marlowContexts = Object.create(null);
  let marlowOpen = false;
  let marlowAbort = null;
  let marlowBusy = false;

  /* Gemini Live Voice WebRTC runtime state */
  let voiceState = "idle"; /* idle | connecting | listening | speaking | tool | error */
  let voiceStatusCustom = "";
  let voiceMuted = false;
  let voiceInteractionId = null;
  let voicePeer = null;
  let voiceDataChannel = null;
  let voiceLocalStream = null;
  let voiceRemoteStream = null;
  let voiceAudioSenders = [];
  let voiceAttemptGen = 0;
  let voiceReconnecting = false;
  let liveTranscripts = Object.create(null);
  let pendingVoiceCitations = [];

  const savedVoicePref = safeStorageGet("cb_marlow_voice");
  if (savedVoicePref && marlowVoiceSelect) {
    const hasOpt = Array.from(marlowVoiceSelect.options).some((o) => o.value === savedVoicePref);
    if (hasOpt) marlowVoiceSelect.value = savedVoicePref;
  }

  function isVoiceActive() {
    return voiceState === "connecting" || voiceState === "listening" || voiceState === "speaking" || voiceState === "tool";
  }

  function isVoiceChannelOpen() {
    return Boolean(voiceDataChannel && voiceDataChannel.readyState === "open");
  }

  function renderVoiceControls() {
    if (!marlowVoiceBar) return;
    const ctx = marlowContexts[currentProfile];
    const voiceEnabled = Boolean(ctx && ctx.voiceEnabled);
    const active = isVoiceActive();

    if (!voiceEnabled && !active && voiceState !== "error") {
      marlowVoiceBar.classList.add("hidden");
      marlowLauncher.classList.remove("voice-live");
      return;
    }

    marlowVoiceBar.classList.remove("hidden");
    marlowVoiceBar.classList.toggle("is-live", active && voiceState !== "connecting");
    marlowLauncher.classList.toggle("voice-live", active);

    if (ctx && Array.isArray(ctx.voiceOptions) && ctx.voiceOptions.length > 0 && marlowVoiceSelect && !active) {
      const prevVal = safeStorageGet("cb_marlow_voice") || marlowVoiceSelect.value || ctx.voiceName || "Puck";
      const existingIds = Array.from(marlowVoiceSelect.options).map((o) => o.value).join(",");
      const nextIds = ctx.voiceOptions.map((o) => o.id).join(",");
      if (existingIds !== nextIds) {
        marlowVoiceSelect.innerHTML = ctx.voiceOptions.map((o) =>
          '<option value="' + esc(o.id) + '">' + esc(o.label) + "</option>"
        ).join("");
      }
      if (Array.from(marlowVoiceSelect.options).some((o) => o.value === prevVal)) {
        marlowVoiceSelect.value = prevVal;
      }
    }

    marlowVoiceBtn.disabled = voiceState === "connecting";
    marlowVoiceBtn.classList.toggle("is-active", active && voiceState !== "connecting");
    marlowVoiceBtn.setAttribute("aria-pressed", active ? "true" : "false");
    marlowVoiceBtnLabel.textContent =
      voiceState === "connecting" ? "Connecting…" : active ? "End Voice" : "Talk Live";

    marlowMuteBtn.classList.toggle("hidden", !active || voiceState === "connecting");
    marlowMuteBtn.classList.toggle("is-muted", voiceMuted);
    marlowMuteBtn.setAttribute("aria-pressed", voiceMuted ? "true" : "false");
    marlowMuteBtn.textContent = voiceMuted ? "Unmute" : "Mute";

    if (marlowVoiceSelect) {
      marlowVoiceSelect.classList.toggle("hidden", active);
    }

    const waveLive = (voiceState === "listening" && !voiceMuted) || voiceState === "speaking" || voiceState === "tool";
    marlowVoiceWave.classList.toggle("active", waveLive);
    marlowVoiceWave.classList.toggle("speaking", voiceState === "speaking");
    marlowVoiceWave.classList.toggle("muted", active && voiceMuted);
    marlowHeaderAvatar.classList.toggle("is-speaking", voiceState === "speaking");
    if (voiceState === "tool") {
      marlowHeaderAvatar.classList.add("is-thinking");
    } else if (!marlowBusy) {
      marlowHeaderAvatar.classList.remove("is-thinking");
    }

    let statusText = "Two-way voice ready";
    if (voiceStatusCustom) {
      statusText = voiceStatusCustom;
    } else if (voiceState === "connecting") {
      statusText = "Connecting to Marlow's voice…";
    } else if (voiceState === "tool") {
      statusText = "Checking your ChartBridge records…";
    } else if (voiceState === "speaking") {
      statusText = voiceMuted
        ? "Marlow is speaking (mic muted)"
        : "Marlow is speaking — talk anytime to jump in";
    } else if (voiceState === "listening") {
      statusText = voiceMuted
        ? "Microphone muted — tap Unmute to talk"
        : "Listening — ask anything or chat back naturally";
    }
    marlowVoiceStatus.textContent = statusText;

    if (marlowLauncherSub) {
      const activeProf = (profilesList || []).find((p) => p.id === currentProfile);
      const label = (ctx && ctx.activeProfile && ctx.activeProfile.label) || (activeProf && activeProf.label) || "Primary";
      const household = (ctx && Array.isArray(ctx.householdProfiles) && ctx.householdProfiles.length > 0)
        ? ctx.householdProfiles
        : (profilesList || []);
      const multiProfile = household.length > 1;
      if (active) {
        marlowLauncherSub.textContent = voiceMuted ? "Live voice (mic muted)" : "Live voice active · Tap to open";
      } else if (voiceEnabled) {
        marlowLauncherSub.textContent = multiProfile ? label + " & family · Voice ready" : label + " · Voice ready";
      } else {
        marlowLauncherSub.textContent = multiProfile ? label + " & family guide" : label + "'s health guide";
      }
    }
  }

  function formatMarlowHtml(raw) {
    const safe = esc(raw || "");
    const lines = safe.split("\\n");
    const html = [];
    let inList = false;
    const inlineMd = (s) =>
      s
        .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>")
        .replace(/\\x60([^\\x60]+)\\x60/g, "<code>$1</code>");
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) {
        if (inList) { html.push("</ul>"); inList = false; }
        continue;
      }
      const bullet = /^[-*]\\s+(.+)$/.exec(trimmed);
      if (bullet) {
        if (!inList) { html.push("<ul>"); inList = true; }
        html.push("<li>" + inlineMd(bullet[1]) + "</li>");
      } else {
        if (inList) { html.push("</ul>"); inList = false; }
        html.push("<p>" + inlineMd(trimmed) + "</p>");
      }
    }
    if (inList) html.push("</ul>");
    return html.join("") || "<p>" + safe + "</p>";
  }

  function currentActiveTabName() {
    const activeBtn = document.querySelector(".tabs .tab.active");
    return activeBtn && activeBtn.dataset.tab ? activeBtn.dataset.tab : "google";
  }

  function renderMarlowThread() {
    const thread = marlowThreads[currentProfile] || [];
    marlowMessagesEl.innerHTML = thread.map((m) => {
      if (m.live && (!m.content || !m.content.trim())) {
        return "";
      }
      const liveCls = m.live ? " is-live" : "";
      const voiceBadge = m.viaVoice
        ? '<div class="marlow-voice-tag">' + (m.role === "user" ? "You spoke" : "Marlow spoke") + (m.live ? " · Live" : "") + "</div>"
        : "";
      if (m.role === "user") {
        return '<div class="marlow-msg user' + liveCls + '">' + voiceBadge + "<p>" + esc(m.content) + "</p></div>";
      }
      const citesHtml = Array.isArray(m.citations) && m.citations.length > 0
        ? '<div class="marlow-cites">' + m.citations.slice(0, 4).map((c) =>
            '<span class="marlow-cite">' + esc(c.profileLabel + " · " + c.source) + "</span>"
          ).join("") + "</div>"
        : "";
      return '<div class="marlow-msg assistant' + liveCls + '">' + voiceBadge + formatMarlowHtml(m.content) + citesHtml + "</div>";
    }).join("") + (marlowBusy
      ? '<div class="marlow-msg assistant"><span class="marlow-thinking"><i></i><i></i><i></i> Checking synced records...</span></div>'
      : "");
    marlowMessagesEl.scrollTop = marlowMessagesEl.scrollHeight;
  }

  function renderMarlowHeaderAndChips() {
    const ctx = marlowContexts[currentProfile];
    const activeProf = (profilesList || []).find((p) => p.id === currentProfile);
    const label = (ctx && ctx.activeProfile && ctx.activeProfile.label) || (activeProf && activeProf.label) || "Primary";
    const household = (ctx && Array.isArray(ctx.householdProfiles) && ctx.householdProfiles.length > 0)
      ? ctx.householdProfiles
      : (profilesList || []);
    const multiProfile = household.length > 1;
    marlowScopeLine.textContent = multiProfile
      ? "Viewing " + label + "'s records · Family access ready"
      : "Viewing " + label + "'s records";
    marlowInput.placeholder = isVoiceActive()
      ? "Type anytime to jump into the voice chat..."
      : multiProfile
        ? "Ask Marlow about " + label + " (or family)..."
        : "Ask Marlow about " + label + "...";
    if (household.length > 1) {
      marlowProfilesEl.innerHTML =
        '<span class="marlow-profiles-label">Focus:</span>' +
        household.map((p) =>
          '<button type="button" class="marlow-prof-pill' + (p.id === currentProfile ? " active" : "") + '" aria-pressed="' + (p.id === currentProfile ? "true" : "false") + '" data-marlow-prof="' + esc(p.id) + '">' +
          esc(p.label) + "</button>"
        ).join("");
      marlowProfilesEl.classList.remove("hidden");
      marlowProfilesEl.querySelectorAll("[data-marlow-prof]").forEach((b) => {
        b.addEventListener("click", () => {
          const target = b.getAttribute("data-marlow-prof") || "default";
          switchDashboardProfile(target);
        });
      });
    } else {
      marlowProfilesEl.innerHTML = "";
      marlowProfilesEl.classList.add("hidden");
    }

    const chips = (ctx && Array.isArray(ctx.quickPrompts)) ? ctx.quickPrompts : [];
    marlowChipsEl.innerHTML = chips.map((c, i) =>
      '<button type="button" class="marlow-chip" data-chip-idx="' + i + '">' + esc(c.label) + "</button>"
    ).join("");
    marlowChipsEl.querySelectorAll(".marlow-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-chip-idx"));
        const item = chips[idx];
        if (item && item.prompt && !marlowBusy) {
          void sendMarlowMessage(item.prompt);
        }
      });
    });
    renderVoiceControls();
  }

  /* ---- Gemini Live Voice WebRTC Engine ----------------------------------- */
  function sendVoiceEvent(payload) {
    if (!isVoiceChannelOpen()) return false;
    try {
      const encoded = JSON.stringify(payload);
      const maxBytes = (voicePeer && voicePeer.sctp && voicePeer.sctp.maxMessageSize > 0)
        ? Math.min(voicePeer.sctp.maxMessageSize - 1024, 60000)
        : 58000;
      if (typeof TextEncoder === "function" && new TextEncoder().encode(encoded).byteLength > maxBytes) {
        return false;
      }
      voiceDataChannel.send(encoded);
      return true;
    } catch {
      return false;
    }
  }

  function finalizeAllLiveTranscripts() {
    const keys = Object.keys(liveTranscripts);
    if (keys.length === 0) return;
    keys.forEach((id) => {
      const entry = liveTranscripts[id];
      if (!entry) return;
      entry.live = false;
      entry.content = ((entry._committed || "") + (entry._interim || "")).trim();
      if (!entry.content && entry._profile && Array.isArray(marlowThreads[entry._profile])) {
        const idx = marlowThreads[entry._profile].indexOf(entry);
        if (idx !== -1) marlowThreads[entry._profile].splice(idx, 1);
      }
      delete liveTranscripts[id];
    });
    renderMarlowThread();
  }

  function teardownVoicePeerOnly() {
    if (voiceDataChannel) {
      try {
        voiceDataChannel.onopen = null;
        voiceDataChannel.onmessage = null;
        voiceDataChannel.onerror = null;
        voiceDataChannel.onclose = null;
        voiceDataChannel.close();
      } catch {}
      voiceDataChannel = null;
    }
    if (voicePeer) {
      try {
        voicePeer.ontrack = null;
        voicePeer.onconnectionstatechange = null;
        voicePeer.oniceconnectionstatechange = null;
        voicePeer.ondatachannel = null;
        voicePeer.close();
      } catch {}
      voicePeer = null;
    }
    voiceAudioSenders = [];
    voiceRemoteStream = null;
    if (marlowVoiceAudio) {
      try { marlowVoiceAudio.srcObject = null; } catch {}
    }
  }

  function stopMarlowVoiceSession(keepCustomError) {
    voiceAttemptGen++;
    voiceReconnecting = false;
    if (isVoiceChannelOpen()) {
      sendVoiceEvent({ event_type: "interaction.complete" });
    }
    teardownVoicePeerOnly();
    if (voiceLocalStream) {
      try {
        voiceLocalStream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      } catch {}
      voiceLocalStream = null;
    }
    voiceInteractionId = null;
    voiceMuted = false;
    pendingVoiceCitations = [];
    finalizeAllLiveTranscripts();
    if (!keepCustomError) {
      voiceState = "idle";
      voiceStatusCustom = "";
    }
    renderMarlowHeaderAndChips();
  }

  function pushVoiceCitation(cite) {
    if (!cite || !cite.source) return;
    const key = (cite.profileId || "") + ":" + cite.source + ":" + (cite.detail || "");
    const activeAssistantEntry = Object.values(liveTranscripts).find((e) => e && e.role === "assistant");
    if (activeAssistantEntry) {
      if (!Array.isArray(activeAssistantEntry.citations)) activeAssistantEntry.citations = [];
      const exists = activeAssistantEntry.citations.some(
        (c) => (c.profileId || "") + ":" + c.source + ":" + (c.detail || "") === key
      );
      if (!exists) activeAssistantEntry.citations.push(cite);
      renderMarlowThread();
      return;
    }
    const alreadyQueued = pendingVoiceCitations.some(
      (c) => (c.profileId || "") + ":" + c.source + ":" + (c.detail || "") === key
    );
    if (!alreadyQueued) pendingVoiceCitations.push(cite);
  }

  function ensureLiveTranscriptEntry(transcriptId, rawSource) {
    const id = transcriptId || ("_live_" + (rawSource || "model"));
    if (liveTranscripts[id]) return liveTranscripts[id];
    const role = rawSource === "user" ? "user" : "assistant";
    if (!marlowThreads[currentProfile]) marlowThreads[currentProfile] = [];
    const cites = role === "assistant" && pendingVoiceCitations.length > 0
      ? pendingVoiceCitations.splice(0, 4)
      : [];
    const entry = {
      role,
      content: "",
      _committed: "",
      _interim: "",
      _profile: currentProfile,
      viaVoice: true,
      live: true,
      citations: cites,
    };
    liveTranscripts[id] = entry;
    marlowThreads[currentProfile].push(entry);
    return entry;
  }

  async function handleVoiceToolCall(ev, gen) {
    const callId = ev.call_id;
    const toolName = ev.name;
    if (!toolName) return;
    voiceState = "tool";
    voiceStatusCustom = "";
    renderVoiceControls();
    try {
      const res = await fetch(API_BASE + "/assistant/voice/tool", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          profile: currentProfile,
          callId: callId || undefined,
          name: toolName,
          arguments: (ev.arguments && typeof ev.arguments === "object") ? ev.arguments : {},
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (gen !== voiceAttemptGen) return;
      if (res.ok && out && !out.isError) {
        if (out.citation) pushVoiceCitation(out.citation);
        sendVoiceEvent({
          event_type: "function_result",
          call_id: callId,
          name: toolName,
          is_error: false,
          result: out.result !== undefined ? out.result : {},
        });
      } else {
        sendVoiceEvent({
          event_type: "function_result",
          call_id: callId,
          name: toolName,
          is_error: true,
          result: { error: (out && out.error) || "Couldn't read that chart item." },
        });
      }
    } catch {
      if (gen !== voiceAttemptGen) return;
      sendVoiceEvent({
        event_type: "function_result",
        call_id: callId,
        name: toolName,
        is_error: true,
        result: { error: "Temporary network interruption while reading records." },
      });
    } finally {
      if (gen === voiceAttemptGen && voiceState === "tool") {
        voiceState = "listening";
        renderVoiceControls();
      }
    }
  }

  function handleVoiceServerEvent(ev, gen) {
    if (!ev || typeof ev !== "object" || gen !== voiceAttemptGen) return;
    const type = ev.event_type;
    if (!type) return;

    if (type === "output.transcript.start") {
      ensureLiveTranscriptEntry(ev.transcript_id, ev.source);
      if (ev.source === "model") {
        voiceState = "speaking";
      } else if (ev.source === "user" && voiceState !== "tool") {
        voiceState = "listening";
      }
      voiceStatusCustom = "";
      renderVoiceControls();
      return;
    }

    if (type === "output.transcript.delta") {
      const entry = ensureLiveTranscriptEntry(ev.transcript_id, ev.source);
      const piece = typeof ev.text === "string" ? ev.text : "";
      if (ev.transcription_type === "interim") {
        entry._interim = piece;
      } else {
        entry._committed = (entry._committed || "") + piece;
        entry._interim = "";
      }
      entry.content = ((entry._committed || "") + (entry._interim || "")).trim();
      if (entry.role === "assistant" && voiceState !== "tool") {
        voiceState = "speaking";
        renderVoiceControls();
      }
      renderMarlowThread();
      return;
    }

    if (type === "output.transcript.stop") {
      const id = ev.transcript_id;
      const entry = id ? liveTranscripts[id] : null;
      if (entry) {
        entry.live = false;
        entry.content = ((entry._committed || "") + (entry._interim || "")).trim();
        if (entry.role === "assistant" && pendingVoiceCitations.length > 0) {
          entry.citations = (entry.citations || []).concat(pendingVoiceCitations.splice(0, 4));
        }
        if (!entry.content && entry._profile && Array.isArray(marlowThreads[entry._profile])) {
          const idx = marlowThreads[entry._profile].indexOf(entry);
          if (idx !== -1) marlowThreads[entry._profile].splice(idx, 1);
        }
        delete liveTranscripts[id];
        renderMarlowThread();
      }
      return;
    }

    if (type === "output.interrupted") {
      Object.keys(liveTranscripts).forEach((id) => {
        const entry = liveTranscripts[id];
        if (entry && entry.role === "assistant") {
          entry.live = false;
          entry.content = ((entry._committed || "") + (entry._interim || "")).trim();
          if (!entry.content && entry._profile && Array.isArray(marlowThreads[entry._profile])) {
            const idx = marlowThreads[entry._profile].indexOf(entry);
            if (idx !== -1) marlowThreads[entry._profile].splice(idx, 1);
          }
          delete liveTranscripts[id];
        }
      });
      voiceState = "listening";
      voiceStatusCustom = "";
      renderVoiceControls();
      renderMarlowThread();
      return;
    }

    if (type === "function_call") {
      void handleVoiceToolCall(ev, gen);
      return;
    }

    if (type === "interaction.status_update") {
      if (ev.status === "idle" && voiceState !== "tool") {
        voiceState = "listening";
        voiceStatusCustom = "";
        renderVoiceControls();
      }
      return;
    }

    if (type === "interaction.requires_reconnection") {
      if (!voiceReconnecting && voiceInteractionId && voiceLocalStream) {
        voiceReconnecting = true;
        void connectVoicePeerConnection(gen, true);
      }
      return;
    }

    if (type === "error") {
      const errMsg = (ev.error && typeof ev.error.message === "string" && ev.error.message.trim())
        ? ev.error.message.trim().slice(0, 140)
        : "Voice connection hit a snag — tap Talk Live to reconnect.";
      voiceState = "error";
      voiceStatusCustom = errMsg;
      stopMarlowVoiceSession(true);
      return;
    }

    if (type === "interaction.completed" || type === "interaction.cancelled") {
      stopMarlowVoiceSession(false);
    }
  }

  function decodeVoiceChannelPayload(rawData) {
    let text = null;
    if (typeof rawData === "string") {
      text = rawData;
    } else if (rawData instanceof ArrayBuffer && typeof TextDecoder === "function") {
      text = new TextDecoder().decode(rawData);
    } else if (ArrayBuffer.isView(rawData) && typeof TextDecoder === "function") {
      text = new TextDecoder().decode(rawData);
    }
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (parsed && Array.isArray(parsed.events)) return parsed.events;
      return parsed ? [parsed] : [];
    } catch {
      return [];
    }
  }

  async function connectVoicePeerConnection(gen, isReconnect) {
    try {
      teardownVoicePeerOnly();
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      voicePeer = pc;

      const remoteTracks = [];
      pc.addEventListener("track", (event) => {
        if (gen !== voiceAttemptGen) return;
        if (event.track && event.track.kind === "audio" && remoteTracks.indexOf(event.track) === -1) {
          remoteTracks.push(event.track);
        } else if (event.streams && event.streams[0]) {
          event.streams[0].getAudioTracks().forEach((t) => {
            if (remoteTracks.indexOf(t) === -1) remoteTracks.push(t);
          });
        }
        if (remoteTracks.length > 0 && marlowVoiceAudio) {
          voiceRemoteStream = new MediaStream(remoteTracks);
          if (marlowVoiceAudio.srcObject !== voiceRemoteStream) {
            marlowVoiceAudio.srcObject = voiceRemoteStream;
          }
          const playRes = marlowVoiceAudio.play();
          if (playRes && typeof playRes.catch === "function") playRes.catch(() => {});
        }
      });

      let channelOpenResolve = null;
      let channelOpenReject = null;
      let channelSettled = false;
      const channelReadyPromise = new Promise((resolve, reject) => {
        channelOpenResolve = resolve;
        channelOpenReject = reject;
      });
      channelReadyPromise.catch(() => {});

      const bindDataChannel = (ch) => {
        if (!ch) return;
        ch.binaryType = "arraybuffer";
        voiceDataChannel = ch;
        const onOpen = () => {
          if (gen !== voiceAttemptGen) return;
          voiceDataChannel = ch;
          if (!channelSettled) {
            channelSettled = true;
            channelOpenResolve();
          }
        };
        ch.onopen = onOpen;
        ch.onmessage = (msgEv) => {
          if (gen !== voiceAttemptGen) return;
          const events = decodeVoiceChannelPayload(msgEv.data);
          for (let i = 0; i < events.length; i++) {
            handleVoiceServerEvent(events[i], gen);
          }
        };
        ch.onerror = () => {
          if (gen !== voiceAttemptGen) return;
          if (!channelSettled) {
            channelSettled = true;
            channelOpenReject(new Error("Voice events channel failed to open."));
          }
        };
        ch.onclose = () => {
          if (gen !== voiceAttemptGen || voiceReconnecting) return;
          if (!channelSettled) {
            channelSettled = true;
            channelOpenReject(new Error("Voice events channel closed during setup."));
            return;
          }
          stopMarlowVoiceSession(false);
        };
        if (ch.readyState === "open") onOpen();
      };

      pc.addEventListener("datachannel", (ev) => {
        if (gen !== voiceAttemptGen || !ev.channel) return;
        if (!ev.channel.label || ev.channel.label === "events") {
          bindDataChannel(ev.channel);
        }
      });

      const onConnChange = () => {
        if (gen !== voiceAttemptGen || voiceReconnecting) return;
        if (pc.connectionState === "failed" || pc.iceConnectionState === "failed") {
          voiceState = "error";
          voiceStatusCustom = "Voice audio connection dropped — tap Talk Live to reconnect.";
          stopMarlowVoiceSession(true);
        }
      };
      pc.addEventListener("connectionstatechange", onConnChange);
      pc.addEventListener("iceconnectionstatechange", onConnChange);

      let hasLocalAudio = false;
      if (voiceLocalStream) {
        voiceLocalStream.getAudioTracks().forEach((track) => {
          hasLocalAudio = true;
          track.enabled = !voiceMuted;
          const sender = pc.addTrack(track, voiceLocalStream);
          if (sender) voiceAudioSenders.push(sender);
        });
      }
      if (typeof pc.addTransceiver === "function") {
        if (!hasLocalAudio) pc.addTransceiver("audio", { direction: "recvonly" });
        pc.addTransceiver("video", { direction: "recvonly" });
      }

      const dc = pc.createDataChannel("events");
      bindDataChannel(dc);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (pc.iceGatheringState !== "complete") {
        await new Promise((resolve) => {
          const finish = () => {
            pc.removeEventListener("icegatheringstatechange", check);
            clearTimeout(timer);
            resolve();
          };
          const check = () => {
            if (pc.iceGatheringState === "complete") finish();
          };
          const timer = setTimeout(finish, 350);
          pc.addEventListener("icegatheringstatechange", check);
        });
      }
      if (gen !== voiceAttemptGen) return;

      const offerSdp = (pc.localDescription && pc.localDescription.sdp) || offer.sdp;
      const chosenVoice = (marlowVoiceSelect && marlowVoiceSelect.value) || "Puck";
      const priorHistory = (marlowThreads[currentProfile] || [])
        .filter((m) => (m.role === "user" || m.role === "assistant") && m.content && !m.live)
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch(API_BASE + "/assistant/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          profile: currentProfile,
          offerSdp,
          voice: chosenVoice,
          interactionId: isReconnect && voiceInteractionId ? voiceInteractionId : undefined,
          history: isReconnect ? undefined : priorHistory,
          viewContext: { activeTab: currentActiveTabName(), days: currentDays },
        }),
      });
      const sessionData = await res.json().catch(() => ({}));
      if (gen !== voiceAttemptGen) return;

      if (!res.ok || !sessionData.answerSdp) {
        let msg = "Couldn't start Live Voice right now — please try again.";
        if (res.status === 401) msg = "Your browser session expired — please refresh and sign in again.";
        else if (sessionData && typeof sessionData.error === "string" && sessionData.error.trim()) {
          msg = sessionData.error.trim();
        }
        throw new Error(msg);
      }

      voiceInteractionId = sessionData.interactionId;
      await pc.setRemoteDescription({ type: "answer", sdp: sessionData.answerSdp });
      if (gen !== voiceAttemptGen) return;

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("Timed out establishing live audio channel — please try again."));
        }, 12000);
        channelReadyPromise.then(
          () => { clearTimeout(timer); resolve(); },
          (err) => { clearTimeout(timer); reject(err); }
        );
      });
      if (gen !== voiceAttemptGen) return;

      voiceReconnecting = false;
      voiceState = "listening";
      voiceStatusCustom = "";
      renderMarlowHeaderAndChips();

      if (!isReconnect) {
        sendVoiceEvent({
          event_type: "input",
          content: [
            {
              type: "text",
              text: "Hi Marlow! I just connected to talk with you live. Greet me warmly in one or two short spoken sentences and ask how I'm feeling today or what I'd like to look through together.",
            },
          ],
        });
      }
    } catch (err) {
      if (gen !== voiceAttemptGen) return;
      voiceReconnecting = false;
      voiceState = "error";
      voiceStatusCustom = (err && err.message) ? String(err.message).slice(0, 160) : "Couldn't connect Live Voice.";
      stopMarlowVoiceSession(true);
    }
  }

  async function toggleMarlowVoiceSession() {
    if (isVoiceActive()) {
      stopMarlowVoiceSession(false);
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function" || typeof RTCPeerConnection !== "function") {
      voiceState = "error";
      voiceStatusCustom = "Live Voice requires a modern browser with microphone and WebRTC support ( over HTTPS ).";
      renderVoiceControls();
      return;
    }

    const gen = ++voiceAttemptGen;
    voiceState = "connecting";
    voiceStatusCustom = "";
    voiceMuted = false;
    renderMarlowHeaderAndChips();

    if (marlowVoiceAudio) {
      marlowVoiceAudio.muted = false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (gen !== voiceAttemptGen) {
        stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
        return;
      }
      voiceLocalStream = stream;
    } catch (err) {
      if (gen !== voiceAttemptGen) return;
      const name = (err && err.name) ? String(err.name) : "";
      voiceState = "error";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        voiceStatusCustom = "Microphone permission was blocked — allow mic access in your browser address bar and press Talk Live.";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        voiceStatusCustom = "No microphone detected — connect a mic or headset and press Talk Live.";
      } else {
        voiceStatusCustom = "Couldn't open your microphone — check browser audio settings and try again.";
      }
      renderVoiceControls();
      return;
    }

    await connectVoicePeerConnection(gen, false);
  }

  function toggleVoiceMute() {
    if (!isVoiceActive()) return;
    voiceMuted = !voiceMuted;
    if (voiceLocalStream) {
      voiceLocalStream.getAudioTracks().forEach((t) => { t.enabled = !voiceMuted; });
    }
    voiceAudioSenders.forEach((s) => {
      if (s && s.track) s.track.enabled = !voiceMuted;
    });
    renderVoiceControls();
  }

  async function loadMarlowContext(profId) {
    const target = profId || currentProfile;
    try {
      const qs = target && target !== "default" ? "?profile=" + encodeURIComponent(target) : "";
      const res = await fetch(API_BASE + "/assistant/context" + qs, { cache: "no-store" });
      if (!res.ok) return;
      const ctx = await res.json();
      marlowContexts[target] = ctx;
      if (ctx.householdProfiles && Array.isArray(ctx.householdProfiles)) {
        let changed = false;
        ctx.householdProfiles.forEach((hp) => {
          const match = profilesList.find((p) => p.id === hp.id);
          if (match && match.label === "Primary" && hp.label && hp.label !== "Primary") {
            match.label = hp.label;
            changed = true;
          }
        });
        if (changed) renderProfileSwitcher();
      }
      if (!marlowThreads[target] || marlowThreads[target].length === 0) {
        marlowThreads[target] = [{ role: "assistant", content: ctx.greeting, citations: [] }];
      }
      if (target === currentProfile) {
        renderMarlowHeaderAndChips();
        renderMarlowThread();
      }
    } catch {}
  }

  function setMarlowOpen(nextOpen, restoreFocus) {
    marlowOpen = Boolean(nextOpen);
    document.body.classList.toggle("marlow-open", marlowOpen);
    marlowDrawer.classList.toggle("hidden", !marlowOpen);
    marlowLauncher.classList.toggle("hidden", marlowOpen);
    marlowLauncher.setAttribute("aria-expanded", marlowOpen ? "true" : "false");
    safeStorageSet("cb_marlow_open", marlowOpen ? "1" : "0");
    if (marlowOpen) {
      if (!marlowContexts[currentProfile]) void loadMarlowContext(currentProfile);
      else {
        renderMarlowHeaderAndChips();
        renderMarlowThread();
      }
      setTimeout(() => { try { marlowInput.focus(); } catch {} }, 40);
    } else {
      renderVoiceControls();
      if (restoreFocus) {
        setTimeout(() => { try { marlowLauncher.focus(); } catch {} }, 20);
      }
    }
  }

  async function sendMarlowMessage(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || marlowBusy) return;
    const profAtSend = currentProfile;
    if (!marlowThreads[profAtSend]) marlowThreads[profAtSend] = [];

    /* When Gemini Live Voice is connected, route typed messages or quick-prompt chips directly
       into the live voice session with mode: "immediate" (instant text barge-in, answered out loud!). */
    if (isVoiceActive() && isVoiceChannelOpen()) {
      marlowThreads[profAtSend].push({ role: "user", content: trimmed });
      marlowInput.value = "";
      renderMarlowThread();
      const sent = sendVoiceEvent({
        event_type: "input",
        content: [{ type: "text", text: trimmed }],
        mode: "immediate",
      });
      if (sent) return;
    }

    const priorHistory = marlowThreads[profAtSend]
      .filter((m) => (m.role === "user" || m.role === "assistant") && m.content && !m.live)
      .slice(-12)
      .map((m) => ({ role: m.role, content: m.content }));

    marlowThreads[profAtSend].push({ role: "user", content: trimmed });
    marlowInput.value = "";
    marlowBusy = true;
    marlowSendBtn.disabled = true;
    marlowHeaderAvatar.classList.add("is-thinking");
    renderMarlowThread();

    if (marlowAbort) marlowAbort.abort();
    marlowAbort = typeof AbortController !== "undefined" ? new AbortController() : null;
    try {
      const res = await fetch(API_BASE + "/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        signal: marlowAbort ? marlowAbort.signal : undefined,
        body: JSON.stringify({
          profile: profAtSend,
          message: trimmed,
          history: priorHistory,
          viewContext: { activeTab: currentActiveTabName(), days: currentDays },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        let friendlyErr = "Sorry, I ran into a temporary snag checking your records. Please try again.";
        if (res.status === 401) {
          friendlyErr = "Your browser session expired — please refresh and sign in again to continue.";
        } else if (res.status === 403) {
          friendlyErr = "This login only has access to its assigned health profile.";
        } else if (res.status === 429) {
          friendlyErr = "Too many questions at once — please wait a few seconds and try again.";
        } else if (data && typeof data.error === "string" && data.error.trim() && data.error.trim()[0] !== "[" && data.error.trim()[0] !== "{") {
          friendlyErr = data.error.replace(/Run:\\s*chartbridge-mcp[^\\n.]*/gi, "Please reconnect that health source.").trim();
        }
        marlowThreads[profAtSend].push({
          role: "assistant",
          content: friendlyErr,
          citations: [],
        });
      } else {
        marlowThreads[profAtSend].push({
          role: "assistant",
          content: data.reply || "I couldn't find matching records for that question — try phrasing it another way.",
          citations: Array.isArray(data.citations) ? data.citations : [],
        });
      }
    } catch (err) {
      if (!err || err.name !== "AbortError") {
        marlowThreads[profAtSend].push({
          role: "assistant",
          content: "Connection interrupted while checking your records. Please try asking again.",
          citations: [],
        });
      }
    } finally {
      marlowBusy = false;
      marlowSendBtn.disabled = false;
      if (voiceState !== "tool") marlowHeaderAvatar.classList.remove("is-thinking");
      if (profAtSend === currentProfile) renderMarlowThread();
    }
  }

  onProfileSwitchedHook = (nextProf) => {
    if (marlowAbort) {
      marlowAbort.abort();
      marlowAbort = null;
      marlowBusy = false;
      marlowSendBtn.disabled = false;
      if (voiceState !== "tool") marlowHeaderAvatar.classList.remove("is-thinking");
    }
    void loadMarlowContext(nextProf);
  };

  if (marlowVoiceBtn) {
    marlowVoiceBtn.addEventListener("click", () => {
      void toggleMarlowVoiceSession();
    });
  }
  if (marlowMuteBtn) {
    marlowMuteBtn.addEventListener("click", () => {
      toggleVoiceMute();
    });
  }
  if (marlowVoiceSelect) {
    marlowVoiceSelect.addEventListener("change", () => {
      safeStorageSet("cb_marlow_voice", marlowVoiceSelect.value);
    });
  }
  window.addEventListener("pagehide", () => {
    if (isVoiceActive()) stopMarlowVoiceSession(false);
  });

  marlowLauncher.addEventListener("click", () => setMarlowOpen(true));
  marlowCloseBtn.addEventListener("click", () => setMarlowOpen(false, true));
  marlowResetBtn.addEventListener("click", () => {
    if (isVoiceActive()) stopMarlowVoiceSession(false);
    if (marlowAbort) marlowAbort.abort();
    marlowBusy = false;
    marlowSendBtn.disabled = false;
    marlowHeaderAvatar.classList.remove("is-thinking");
    const ctx = marlowContexts[currentProfile];
    marlowThreads[currentProfile] = ctx && ctx.greeting ? [{ role: "assistant", content: ctx.greeting, citations: [] }] : [];
    renderMarlowThread();
    marlowInput.focus();
  });
  marlowSizeBtn.addEventListener("click", () => {
    const exp = marlowDrawer.classList.toggle("expanded");
    marlowSizeBtn.textContent = exp ? "Compact" : "Expand";
  });
  marlowForm.addEventListener("submit", (e) => {
    e.preventDefault();
    void sendMarlowMessage(marlowInput.value);
  });
  /* Modern Web Guidance: IME-safe Enter-to-submit (guards event.isComposing and Safari keyCode 229) */
  marlowInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      marlowForm.requestSubmit();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && marlowOpen && (!detailDialog || !detailDialog.open)) {
      setMarlowOpen(false, true);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setMarlowOpen(!marlowOpen, marlowOpen);
    }
  });

  /* On-demand fresh load on open — zero wasteful background polling */
  loadProfiles().then(() => {
    void loadMarlowContext(currentProfile);
    if (safeStorageGet("cb_marlow_open") === "1") setMarlowOpen(true);
    return Promise.all([loadLive("fresh"), loadOverview(), loadRecords()]);
  });
})();
</script>
</body>
</html>`;
}

function renderLegalPage(title: string, subtitle: string, bodyHtml: string, active: "privacy" | "terms"): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<link rel="icon" type="image/png" href="/icon.png" />
<title>${title} — ChartBridge</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; min-height: 100dvh; padding: 28px 20px 64px;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    color: #1c1917; line-height: 1.6;
    background:
      radial-gradient(880px circle at 6% 0%, rgba(27, 107, 80, 0.08), transparent 55%),
      radial-gradient(740px circle at 95% 10%, rgba(185, 43, 43, 0.06), transparent 55%),
      #f7f4ef;
  }
  .wrap { max-width: 760px; margin: 0 auto; }
  .header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    padding: 14px 18px; border-radius: 18px; margin-bottom: 22px;
    background: rgba(255, 255, 255, 0.92); border: 1px solid #e6dfd4;
    box-shadow: 0 8px 28px rgba(28, 25, 23, 0.06);
  }
  .brand { display: flex; align-items: center; gap: 12px; text-decoration: none; color: inherit; }
  .brand-icon { width: 38px; height: 38px; border-radius: 11px; overflow: hidden; border: 1px solid #e6dfd4; flex-shrink: 0; }
  .brand-icon img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .brand-title { font-size: 16px; font-weight: 700; letter-spacing: -0.02em; }
  .brand-sub { font-size: 12px; color: #524c45; }
  .nav { display: flex; gap: 10px; font-size: 13px; font-weight: 600; }
  .nav a { color: #524c45; text-decoration: none; padding: 6px 12px; border-radius: 10px; border: 1px solid transparent; }
  .nav a:hover { color: #1c1917; background: #f2ede5; }
  .nav a.active { color: #1b6b50; background: rgba(27, 107, 80, 0.11); border-color: rgba(27, 107, 80, 0.28); }
  .card {
    background: #ffffff; border: 1px solid #e6dfd4; border-radius: 20px;
    padding: 28px 30px; box-shadow: 0 8px 28px rgba(28, 25, 23, 0.06);
  }
  h1 { margin: 0 0 4px; font-size: 26px; font-weight: 700; letter-spacing: -0.02em; text-wrap: balance; }
  .subtitle { margin: 0 0 22px; font-size: 13.5px; color: #524c45; }
  h2 { margin: 22px 0 8px; font-size: 16px; font-weight: 700; color: #1b6b50; text-wrap: balance; }
  p, ul { margin: 0 0 12px; font-size: 14.5px; color: #292524; }
  ul { padding-left: 20px; }
  li { margin-bottom: 6px; }
  code { background: #f2ede5; padding: 2px 6px; border-radius: 6px; font-size: 13px; color: #1c1917; }
  a { color: #1b6b50; }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <a class="brand" href="/">
      <div class="brand-icon"><img src="/icon.png" alt="ChartBridge" width="38" height="38" /></div>
      <div>
        <div class="brand-title">ChartBridge</div>
        <div class="brand-sub">By Liquid Monks</div>
      </div>
    </a>
    <nav class="nav">
      <a href="/privacy"${active === "privacy" ? ' class="active"' : ""}>Privacy Policy</a>
      <a href="/terms"${active === "terms" ? ' class="active"' : ""}>Terms of Use</a>
      <a href="/">Dashboard</a>
    </nav>
  </div>
  <main class="card">
    <h1>${title}</h1>
    <p class="subtitle">${subtitle}</p>
    ${bodyHtml}
  </main>
</div>
</body>
</html>`;
}

export function renderPrivacyHtml(): string {
  return renderLegalPage(
    "Privacy Policy",
    "Last updated: January 1, 2027 · ChartBridge MCP by Liquid Monks",
    `
    <h2>1. Local-First &amp; Private-Instance Architecture</h2>
    <p>ChartBridge MCP is a personal, read-only health data bridge operated on your own machine or private server. Liquid Monks does not operate a multi-tenant cloud service, does not collect telemetry, and never sells, rents, or shares your health records with third parties or advertisers.</p>

    <h2>2. Data Accessed (Read-Only)</h2>
    <p>When you explicitly authorize access via OAuth 2.0 (PKCE), ChartBridge reads only the health record categories you approve from:</p>
    <ul>
      <li><strong>Epic SMART on FHIR R4 / MyChart (e.g., LiveWell):</strong> patient demographics, allergies, medications, conditions, immunizations, lab/vital observations, and clinical visit notes.</li>
      <li><strong>Google Health API v4:</strong> activity, heart rate, resting heart rate, sleep stages, SpO2, weight, and workout metrics.</li>
      <li><strong>Optional Dashboard Sign-In with Google (OpenID Connect):</strong> when enabled on your private instance, ChartBridge requests only basic identity scopes (<code>openid email profile</code>) to verify that your Google account email matches your instance's allowlist and issue a signed, <code>HttpOnly</code> browser session cookie.</li>
    </ul>
    <p>ChartBridge is strictly <strong>read-only</strong> and never modifies, writes, or deletes data in your Epic/MyChart or Google Health accounts.</p>

    <h2>3. Storage &amp; Encryption</h2>
    <p>OAuth tokens and cached health records are stored solely in your private instance's local SQLite cache and encrypted token store, sealed at rest with <strong>AES-256-GCM</strong>. Access to the web dashboard and MCP endpoint is gated by your private access token, household login, and/or allowlisted Google Sign-In session.</p>

    <h2>4. AI Client &amp; Optional Built-In Assistant Access</h2>
    <p>Your records are exposed only to AI assistants that you explicitly connect using your private MCP endpoint and access token, or—when you configure your own API key (such as Google Gemini or OpenAI) on your private instance—to the built-in <strong>Marlow</strong> dashboard health guide solely to answer your interactive questions. When an external API key is configured, Marlow sends only the summarized profile metrics and read-only record excerpts needed for your question over HTTPS to that provider; without an external API key configured, Marlow summarizes records locally on your instance with zero external requests. The public <code>/demo</code> sandbox uses 100% fictional, in-memory synthetic data and never accesses real patient records or external AI APIs.</p>

    <h2>5. Revocation &amp; Deletion</h2>
    <p>You can revoke ChartBridge's access at any time from your MyChart / Epic portal or Google Account permissions, or clear all stored tokens and cached records from your private ChartBridge instance whenever you choose.</p>

    <h2>6. Contact</h2>
    <p>Questions about this Privacy Policy can be sent to <a href="mailto:dev@liquidmonks.com">dev@liquidmonks.com</a>.</p>
    `,
    "privacy",
  );
}

export function renderTermsHtml(): string {
  return renderLegalPage(
    "Terms of Use",
    "Last updated: December 21, 2026 · ChartBridge MCP by Liquid Monks",
    `
    <h2>1. Personal Health Utility — Not a Medical Device</h2>
    <p>ChartBridge MCP is a personal software utility for viewing and summarizing your own health records. <strong>ChartBridge is not a medical device</strong>, does not provide clinical diagnoses, medical advice, or treatment recommendations, and is not a substitute for a licensed healthcare professional. Always verify medical decisions with your clinician.</p>

    <h2>2. Not a HIPAA-Covered Cloud Service</h2>
    <p>ChartBridge is designed for individual, patient-authorized access to your own records on your own hardware or private instance. It is not offered as a commercial HIPAA-covered cloud service.</p>

    <h2>3. Read-Only Access &amp; User Responsibility</h2>
    <p>You are responsible for safeguarding your private access token, vault key, and host environment. ChartBridge connects only to health portals and APIs you explicitly authorize and never writes back to upstream clinical systems.</p>

    <h2>4. Availability &amp; Warranty Disclaimer</h2>
    <p>ChartBridge MCP is open-source software licensed under the MIT License and provided <strong>"as is"</strong> without warranty of any kind. Data completeness and timeliness depend on your upstream EHR (Epic / MyChart) and wearable (Google Health) providers.</p>

    <h2>5. Contact</h2>
    <p>Questions about these Terms of Use can be sent to <a href="mailto:dev@liquidmonks.com">dev@liquidmonks.com</a>.</p>
    `,
    "terms",
  );
}

