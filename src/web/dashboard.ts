/**
 * Private web dashboard for ChartBridge MCP.
 *
 * Self-contained HTML/CSS/SVG/JS (zero external URLs, zero CDN, zero telemetry)
 * styled as a modern glassmorphic health cockpit for Google Health + Epic MyChart / LiveWell
 * and AI agent MCP setup (Gemini, Claude, ChatGPT, Grok Bot).
 */

export function renderLoginHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ChartBridge — Unlock Your Health Hub</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    color: #eef3ff;
    background:
      radial-gradient(600px circle at 15% 15%, rgba(56, 189, 248, 0.16), transparent 60%),
      radial-gradient(560px circle at 85% 85%, rgba(244, 63, 94, 0.14), transparent 60%),
      radial-gradient(500px circle at 75% 20%, rgba(52, 211, 153, 0.12), transparent 60%),
      #060913;
  }
  .card {
    width: 100%; max-width: 420px; padding: 34px 30px; border-radius: 22px;
    background: rgba(16, 23, 42, 0.78); backdrop-filter: blur(20px);
    border: 1px solid rgba(148, 163, 184, 0.18);
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }
  .logo {
    width: 44px; height: 44px; border-radius: 13px; margin-bottom: 16px;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, rgba(244, 63, 94, 0.22), rgba(56, 189, 248, 0.22));
    border: 1px solid rgba(148, 163, 184, 0.2);
  }
  h1 { margin: 0 0 6px; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  p { margin: 0 0 22px; font-size: 13.5px; color: #94a3b8; line-height: 1.5; }
  input {
    width: 100%; padding: 12px 14px; border-radius: 12px; font-size: 14px;
    border: 1px solid rgba(148, 163, 184, 0.22); background: rgba(6, 9, 19, 0.72); color: #eef3ff;
    margin-bottom: 14px; outline: none; transition: border-color 0.2s, box-shadow 0.2s;
  }
  input:focus { border-color: #38bdf8; box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.18); }
  button {
    width: 100%; padding: 12px 16px; border-radius: 12px; border: none; cursor: pointer;
    background: linear-gradient(135deg, #0ea5e9, #38bdf8); color: #041322;
    font-weight: 700; font-size: 14px; transition: transform 0.12s, filter 0.15s;
  }
  button:hover { filter: brightness(1.08); }
  button:active { transform: scale(0.99); }
  .err { color: #fb7185; font-size: 13px; margin-top: 12px; min-height: 18px; }
</style>
</head>
<body>
  <form class="card" id="login-form">
    <div class="logo">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
      </svg>
    </div>
    <h1>ChartBridge</h1>
    <p>Enter your private access token to unlock your encrypted Google Health &amp; LiveWell cockpit.</p>
    <input type="password" id="token" placeholder="Paste access token" autocomplete="current-password" required />
    <button type="submit">Unlock Health Hub</button>
    <div class="err" id="err"></div>
  </form>
<script>
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("err");
  err.textContent = "";
  const token = document.getElementById("token").value.trim();
  const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  if (res.ok) { location.reload(); } else { err.textContent = "Invalid access token. Please try again."; }
});
</script>
</body>
</html>`;
}

export function renderDashboardHtml(mcpEndpointUrl: string): string {
  const safeEndpoint = mcpEndpointUrl.replace(/[<>&"']/g, "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ChartBridge — Personal Health &amp; AI Hub</title>
<style>
  :root {
    --bg: #060913;
    --glass: rgba(16, 23, 42, 0.72);
    --glass-strong: rgba(22, 32, 58, 0.84);
    --border: rgba(148, 163, 184, 0.16);
    --border-bright: rgba(148, 163, 184, 0.28);
    --text: #eef3ff;
    --muted: #94a3b8;
    --rose: #fb7185;
    --cyan: #38bdf8;
    --emerald: #34d399;
    --amber: #fbbf24;
    --violet: #a78bfa;
    --radius: 18px;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; color: var(--text); line-height: 1.5;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
    background:
      radial-gradient(900px circle at 8% -5%, rgba(56, 189, 248, 0.14), transparent 55%),
      radial-gradient(760px circle at 92% 8%, rgba(244, 63, 94, 0.12), transparent 55%),
      radial-gradient(700px circle at 50% 100%, rgba(52, 211, 153, 0.09), transparent 55%),
      var(--bg);
    background-attachment: fixed;
  }
  .num { font-variant-numeric: tabular-nums; }
  .wrap { max-width: 1220px; margin: 0 auto; padding: 20px 20px 72px; }

  /* Sticky glass header */
  header {
    position: sticky; top: 12px; z-index: 20;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px;
    padding: 14px 18px; border-radius: 20px; margin-bottom: 20px;
    background: rgba(12, 18, 34, 0.8); backdrop-filter: blur(20px);
    border: 1px solid var(--border);
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand-icon {
    width: 38px; height: 38px; border-radius: 11px; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center;
    background: linear-gradient(135deg, rgba(244, 63, 94, 0.24), rgba(56, 189, 248, 0.24));
    border: 1px solid rgba(255, 255, 255, 0.12);
  }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .brand p { margin: 1px 0 0; color: var(--muted); font-size: 12px; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px;
    border-radius: 999px; background: rgba(15, 23, 42, 0.7); border: 1px solid var(--border);
    font-size: 11.5px; color: var(--muted);
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #64748b; }
  .dot.ok { background: var(--emerald); box-shadow: 0 0 8px rgba(52, 211, 153, 0.7); }
  button {
    cursor: pointer; border: 1px solid var(--border); background: rgba(30, 41, 59, 0.75);
    color: var(--text); border-radius: 11px; padding: 8px 14px; font-size: 12.5px; font-weight: 600;
    transition: border-color 0.15s, background 0.15s, transform 0.1s;
  }
  button:hover { border-color: rgba(56, 189, 248, 0.55); background: rgba(30, 41, 59, 0.95); }
  button:active { transform: scale(0.98); }
  button.primary {
    background: linear-gradient(135deg, #0ea5e9, #38bdf8); border-color: transparent; color: #041322;
  }
  button.primary:hover { filter: brightness(1.08); }
  button:disabled { opacity: 0.5; cursor: wait; }
  .toast { font-size: 12px; color: var(--emerald); font-weight: 500; }

  /* Segmented navigation */
  .tabs {
    display: inline-flex; flex-wrap: wrap; gap: 6px; padding: 5px; border-radius: 15px;
    background: rgba(15, 23, 42, 0.72); border: 1px solid var(--border); margin-bottom: 22px;
  }
  .tab {
    padding: 8px 16px; border-radius: 11px; border: 1px solid transparent;
    background: transparent; color: var(--muted); font-weight: 600; font-size: 13px;
    display: inline-flex; align-items: center; gap: 7px;
  }
  .tab:hover { color: var(--text); background: rgba(255, 255, 255, 0.04); border-color: transparent; }
  .tab.active {
    background: linear-gradient(180deg, rgba(56, 189, 248, 0.2), rgba(56, 189, 248, 0.08));
    border-color: rgba(56, 189, 248, 0.4); color: #fff;
    box-shadow: 0 4px 16px rgba(14, 165, 233, 0.18);
  }

  /* Live Today Cockpit */
  .live-header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 14px;
  }
  .live-title-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .live-title-group h2 { margin: 0; font-size: 19px; font-weight: 700; letter-spacing: -0.02em; }
  .live-badge {
    display: inline-flex; align-items: center; gap: 7px; font-size: 11.5px; font-weight: 600;
    color: var(--emerald); background: rgba(52, 211, 153, 0.1); border: 1px solid rgba(52, 211, 153, 0.32);
    padding: 4px 11px; border-radius: 999px;
  }
  .pulse {
    width: 8px; height: 8px; border-radius: 50%; background: var(--rose);
    box-shadow: 0 0 10px rgba(251, 113, 133, 0.85);
    animation: cb-pulse 1.5s infinite ease-in-out;
  }
  @keyframes cb-pulse {
    0%, 100% { transform: scale(0.85); opacity: 0.7; }
    50% { transform: scale(1.3); opacity: 1; }
  }
  @keyframes cb-beat {
    0%, 100% { transform: scale(1); }
    14% { transform: scale(1.18); }
    28% { transform: scale(1); }
    42% { transform: scale(1.12); }
    70% { transform: scale(1); }
  }
  .heart-beat { animation: cb-beat 1.8s infinite ease-in-out; transform-origin: center; }

  .hero-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 16px; margin-bottom: 16px;
  }
  .hero-card {
    position: relative; overflow: hidden; border-radius: 22px; padding: 22px;
    background: var(--glass); backdrop-filter: blur(18px);
    border: 1px solid var(--border);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.07);
  }
  .hero-card.hr-glow {
    background: radial-gradient(360px circle at 100% 0%, rgba(244, 63, 94, 0.14), transparent 60%), var(--glass);
  }
  .hero-card.steps-glow {
    background: radial-gradient(360px circle at 100% 0%, rgba(56, 189, 248, 0.15), transparent 60%), var(--glass);
  }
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
    background: rgba(15, 23, 42, 0.72); border: 1px solid var(--border); color: #cbd5e1;
  }
  .live-chart { width: 100%; height: 84px; margin-top: 14px; display: block; }
  .axis-row {
    display: flex; justify-content: space-between; font-size: 10.5px; color: #64748b; margin-top: 4px;
  }
  .ring-legend { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; font-size: 11px; color: var(--muted); }
  .ring-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 5px; }

  /* Mini stat tiles */
  .mini-row {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); gap: 12px; margin-bottom: 28px;
  }
  .mini-card {
    background: var(--glass); backdrop-filter: blur(14px);
    border: 1px solid var(--border); border-radius: 16px; padding: 14px 16px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
    transition: border-color 0.2s, transform 0.15s;
  }
  .mini-card:hover { border-color: var(--border-bright); transform: translateY(-1px); }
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
    background: rgba(15, 23, 42, 0.72); border: 1px solid var(--border);
  }
  .range-btn { padding: 5px 12px; border-radius: 8px; border: none; background: transparent; color: var(--muted); font-size: 12px; }
  .range-btn.active { background: rgba(56, 189, 248, 0.18); color: var(--cyan); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .card {
    background: var(--glass); backdrop-filter: blur(14px);
    border: 1px solid var(--border); border-radius: var(--radius); padding: 17px;
    display: flex; flex-direction: column; gap: 8px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
    transition: border-color 0.2s, transform 0.15s;
  }
  .card:hover { border-color: var(--border-bright); transform: translateY(-2px); }
  .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .card-title { font-size: 12.5px; color: var(--muted); font-weight: 600; display: inline-flex; align-items: center; gap: 6px; }
  .card-date { font-size: 11px; color: #64748b; }
  .card-val { font-size: 28px; font-weight: 800; letter-spacing: -0.02em; }
  .card-val span { font-size: 13px; font-weight: 600; color: var(--muted); margin-left: 4px; }
  .card-stats { display: flex; gap: 12px; font-size: 11.5px; color: var(--muted); }
  .spark { width: 100%; height: 50px; margin-top: 4px; }

  /* Panels & tables */
  .panel {
    background: var(--glass); backdrop-filter: blur(16px);
    border: 1px solid var(--border); border-radius: var(--radius); padding: 20px; margin-bottom: 16px;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
  }
  .panel h3 { margin: 0 0 14px; font-size: 15.5px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
  .banner {
    background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.22);
    border-radius: 14px; padding: 11px 15px; font-size: 12.5px; color: var(--muted); margin-bottom: 18px;
  }
  .banner.allergy {
    background: rgba(244, 63, 94, 0.12); border-color: rgba(244, 63, 94, 0.38); color: #fecdd3;
  }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr:last-child td { border-bottom: none; }
  .badge {
    display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 600;
    background: rgba(30, 41, 59, 0.8); border: 1px solid var(--border); color: var(--muted);
  }
  .badge.active { border-color: rgba(52, 211, 153, 0.45); color: var(--emerald); background: rgba(52, 211, 153, 0.1); }
  .note-box {
    background: rgba(15, 23, 42, 0.65); border: 1px solid var(--border); border-radius: 13px;
    padding: 14px; margin-bottom: 10px;
  }
  .note-text { white-space: pre-wrap; font-size: 13px; color: #cbd5e1; margin-top: 8px; max-height: 260px; overflow-y: auto; line-height: 1.55; }
  input[type="search"] {
    width: 100%; max-width: 520px; padding: 12px 16px; border-radius: 13px;
    border: 1px solid var(--border); background: rgba(15, 23, 42, 0.85); color: var(--text); font-size: 14px;
    outline: none;
  }
  input[type="search"]:focus { border-color: var(--cyan); box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.16); }

  /* AI Agent Connect Grid */
  .agent-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; margin-top: 14px; }
  .agent-card {
    background: rgba(15, 23, 42, 0.72); border: 1px solid var(--border); border-radius: 16px; padding: 18px;
    display: flex; flex-direction: column; gap: 10px;
  }
  .agent-card h4 { margin: 0; font-size: 15px; display: flex; align-items: center; justify-content: space-between; }
  .agent-card p { margin: 0; font-size: 12.5px; color: var(--muted); }
  pre {
    background: rgba(6, 9, 19, 0.85); border: 1px solid var(--border); border-radius: 11px;
    padding: 11px 12px; overflow-x: auto; font-size: 11.5px; color: #cbd5e1; margin: 0;
  }
  .copy-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .copy-btn { padding: 5px 10px; font-size: 11.5px; border-radius: 8px; }
  .prompt-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .prompt-chip {
    font-size: 12px; padding: 7px 12px; border-radius: 999px;
    background: rgba(56, 189, 248, 0.09); border: 1px solid rgba(56, 189, 248, 0.25); color: #bae6fd;
  }
  .empty { color: var(--muted); font-size: 13px; padding: 12px 0; }
  .hidden { display: none; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <div class="brand-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 12h-4l-3 9L9 3l-3 9H2"></path>
        </svg>
      </div>
      <div>
        <h1>ChartBridge</h1>
        <p>Private Encrypted Health Cockpit &amp; AI Agent MCP Hub</p>
      </div>
    </div>
    <div class="controls">
      <span class="pill" id="pill-google"><span class="dot"></span>Google Health</span>
      <span class="pill" id="pill-epic"><span class="dot"></span>Epic / LiveWell</span>
      <button id="btn-live-sync">Refresh Live</button>
      <button class="primary" id="btn-sync">Full Sync</button>
      <span class="toast" id="sync-status"></span>
    </div>
  </header>

  <nav class="tabs">
    <button class="tab active" data-tab="google">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
      Live &amp; Google Health
    </button>
    <button class="tab" data-tab="chart">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>
      Medical Chart (LiveWell)
    </button>
    <button class="tab" data-tab="search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
      Search
    </button>
    <button class="tab" data-tab="agents">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="11" width="18" height="10" rx="2"></rect><circle cx="12" cy="5" r="2"></circle><path d="M12 7v4"></path><line x1="8" y1="16" x2="8" y2="16"></line><line x1="16" y1="16" x2="16" y2="16"></line></svg>
      Connect AI Agents
    </button>
  </nav>

  <section id="view-google">
    <div class="live-header">
      <div class="live-title-group">
        <h2>Live Today</h2>
        <span class="live-badge" id="live-badge"><span class="pulse"></span><span id="live-badge-text">Live · Auto-syncing</span></span>
      </div>
      <span class="card-date" id="live-updated">Syncing...</span>
    </div>

    <div class="hero-grid">
      <div class="hero-card hr-glow">
        <div class="hero-top">
          <div>
            <div class="eyebrow">
              <svg class="heart-beat" width="15" height="15" viewBox="0 0 24 24" fill="#fb7185" stroke="#fb7185" stroke-width="1.5"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
              Heart Rate
            </div>
            <div class="hero-val num" id="live-hr">—<span>bpm</span></div>
            <div class="hero-sub" id="live-hr-sub">Waiting for today's readings...</div>
            <div class="stat-pills" id="live-hr-pills"></div>
          </div>
        </div>
        <div id="live-hr-chart"></div>
        <div class="axis-row" id="live-hr-axis"><span>Today's readings</span><span>Latest</span></div>
      </div>

      <div class="hero-card steps-glow">
        <div class="hero-top">
          <div>
            <div class="eyebrow">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"></path></svg>
              Today's Activity &amp; Steps
            </div>
            <div class="hero-val num" id="live-steps">—<span>steps</span></div>
            <div class="hero-sub" id="live-steps-sub">Goal: 10,000 steps</div>
            <div class="ring-legend" id="live-ring-legend"></div>
          </div>
          <div id="live-steps-ring"></div>
        </div>
        <div id="live-steps-chart"></div>
        <div class="axis-row"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>11p</span></div>
      </div>
    </div>

    <div class="mini-row" id="live-mini-row"></div>

    <div class="section-bar">
      <h2>Historical Trends</h2>
      <div class="range-group">
        <button class="range-btn" data-days="7">7d</button>
        <button class="range-btn active" data-days="30">30d</button>
        <button class="range-btn" data-days="90">90d</button>
      </div>
    </div>
    <div id="google-grid" class="grid"></div>
    <div id="google-empty" class="panel empty hidden">No Google Health metrics cached for this window yet. Click <strong>Full Sync</strong> to pull your latest history.</div>
  </section>

  <section id="view-chart" class="hidden">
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
      <h3>Talk to Your AI Agents About Your Live Vitals &amp; Chart</h3>
      <p style="color:var(--muted); font-size:13px; margin:0 0 12px;">
        ChartBridge exposes <strong>9 read-only MCP tools</strong> (including <code>get_live_vitals</code> for instant Heart Rate &amp; Steps voice answers) and <strong>4 built-in chart prompts</strong> over HTTPS. Connect any of your AI assistants below:
      </p>
      <div class="copy-row" style="margin-bottom:10px;">
        <span style="font-size:12.5px; font-weight:600; color:#cbd5e1;">Live HTTPS MCP Endpoint</span>
        <button class="copy-btn" data-copy="${safeEndpoint}">Copy URL</button>
      </div>
      <pre>${safeEndpoint}</pre>

      <div class="agent-grid">
        <div class="agent-card">
          <h4>Grok Bot (Voice &amp; Chat) <span class="badge active">Capability URL</span></h4>
          <p>In Grok Bot → <strong>Connect Apps → Add Custom MCP</strong>, paste your private capability URL (<code>${safeEndpoint}/&lt;YOUR_TOKEN&gt;</code>). Then just speak: <em>"What is my heart rate right now?"</em></p>
        </div>
        <div class="agent-card">
          <h4>ChatGPT (Voice &amp; Chat) <span class="badge active">Remote MCP</span></h4>
          <p>In ChatGPT → <strong>Settings → Connectors → Add Custom MCP</strong>, enter <code>${safeEndpoint}</code> with header <code>Authorization: Bearer &lt;YOUR_TOKEN&gt;</code>.</p>
        </div>
        <div class="agent-card">
          <h4>Claude (Desktop / Mobile / Code) <span class="badge active">Remote or Local</span></h4>
          <p>Add <code>${safeEndpoint}</code> as a Custom Connector (Bearer auth) for mobile/voice, or use local <code>stdio</code> on your Mac.</p>
        </div>
        <div class="agent-card">
          <h4>Gemini / Antigravity <span class="badge active">MCP Server</span></h4>
          <p>Point your MCP config to <code>${safeEndpoint}</code> with Bearer auth, or run locally via <code>node dist/index.js serve</code>.</p>
        </div>
      </div>

      <div style="margin-top:18px;">
        <div style="font-size:12.5px; font-weight:700; color:#cbd5e1;">Try Speaking or Typing These to Any Connected AI:</div>
        <div class="prompt-chips">
          <span class="prompt-chip">"What is my heart rate right now?"</span>
          <span class="prompt-chip">"How many steps have I taken today?"</span>
          <span class="prompt-chip">"Summarize my medical chart in plain English"</span>
          <span class="prompt-chip">"Explain my active medications and conditions"</span>
          <span class="prompt-chip">"Prepare 5 questions for my next doctor visit"</span>
        </div>
      </div>
    </div>
  </section>

  <div class="banner" style="margin-top:26px;">
    <strong>Private &amp; Read-Only:</strong> Encrypted at rest with AES-256-GCM. ChartBridge is not a medical device—always verify clinical decisions with a licensed healthcare professional.
  </div>
</div>

<script>
(function () {
  let currentDays = 30;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const COLOR_BY_TYPE = {
    "heart-rate": "#fb7185",
    "resting-heart-rate": "#f43f5e",
    "spo2": "#38bdf8",
    "steps": "#38bdf8",
    "distance": "#22d3ee",
    "active-minutes": "#34d399",
    "floors": "#10b981",
    "calories": "#fbbf24",
    "sleep": "#a78bfa",
    "weight": "#60a5fa",
    "body-fat": "#818cf8",
    "exercise": "#2dd4bf",
    "heart-rate-zone": "#fb923c",
    "hrv": "#c084fc",
    "respiratory-rate": "#38bdf8",
  };

  function fmtNum(v, unit) {
    if (v === undefined || v === null) return "—";
    if (unit === "min" && v >= 90) {
      const h = Math.floor(v / 60);
      const m = Math.round(v % 60);
      return h + "h " + m + "m";
    }
    return Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 });
  }

  function timeAgo(iso) {
    if (!iso) return "no readings yet";
    const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 60) return diffSec + "s ago";
    const m = Math.round(diffSec / 60);
    if (m < 60) return m + " min ago";
    const h = Math.round(m / 60);
    if (h < 24) return h + "h ago";
    return new Date(iso).toLocaleDateString();
  }

  function activityRingsSvg(steps, activeMin, cals) {
    const rings = [
      { pct: Math.min(1, (steps || 0) / 10000), r: 34, color: "#38bdf8" },
      { pct: Math.min(1, (activeMin || 0) / 30), r: 25, color: "#34d399" },
      { pct: Math.min(1, (cals || 0) / 2200), r: 16, color: "#fbbf24" },
    ];
    const parts = rings.map((rg) => {
      const c = 2 * Math.PI * rg.r;
      const off = c * (1 - Math.max(0.02, rg.pct));
      return '<circle cx="44" cy="44" r="' + rg.r + '" fill="none" stroke="rgba(148,163,184,0.16)" stroke-width="6"></circle>' +
        '<circle cx="44" cy="44" r="' + rg.r + '" fill="none" stroke="' + rg.color + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" transform="rotate(-90 44 44)"></circle>';
    }).join("");
    return '<svg width="88" height="88" viewBox="0 0 88 88" style="flex-shrink:0;">' + parts + '</svg>';
  }

  function hrAreaSvg(points) {
    if (!points || points.length === 0) return '<div class="empty" style="padding:14px 0 0;">No intraday heart rate points recorded yet today.</div>';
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
      '<defs><linearGradient id="hrGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#fb7185" stop-opacity="0.38"/><stop offset="100%" stop-color="#fb7185" stop-opacity="0.02"/></linearGradient></defs>' +
      '<polygon points="' + areaPts + '" fill="url(#hrGrad)"></polygon>' +
      '<polyline fill="none" stroke="#fb7185" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' + linePts + '"></polyline>' +
      '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="4" fill="#fff" stroke="#fb7185" stroke-width="2.5"></circle>' +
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
      const fill = item.steps > 0 ? "url(#stepGrad)" : "rgba(148,163,184,0.16)";
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(3, stepW - 3).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + fill + '"><title>' + item.hour + ':00 — ' + item.steps + ' steps</title></rect>';
    }).join("");
    return '<svg class="live-chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="stepGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs>' +
      bars + '</svg>';
  }

  function sparkSvg(daily, isBar, color) {
    if (!daily || daily.length === 0) return "";
    const vals = daily.map((d) => d.value);
    const max = Math.max(...vals, 1);
    const min = isBar ? 0 : Math.min(...vals);
    const span = Math.max(max - min, 1);
    const w = 240, h = 48, pad = 4;
    if (isBar) {
      const bw = Math.max(3, (w - pad * 2) / vals.length - 2);
      const rects = vals.map((v, i) => {
        const bh = Math.max(3, ((v - min) / span) * (h - pad * 2));
        const x = pad + i * ((w - pad * 2) / vals.length);
        const y = h - pad - bh;
        return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2.5" fill="' + color + '" opacity="0.88"><title>' + daily[i].date + ': ' + v + '</title></rect>';
      }).join("");
      return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + rects + "</svg>";
    }
    const coords = vals.map((v, i) => {
      const x = pad + (vals.length === 1 ? (w - pad * 2) / 2 : (i / (vals.length - 1)) * (w - pad * 2));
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
        el.innerHTML = '<span class="dot"></span>' + esc(label) + ": not synced";
      }
    };
    setPill("pill-google", "Google Health", bySource["google-health"]);
    setPill("pill-epic", "Epic / LiveWell", bySource["epic-fhir"]);
  }

  async function loadLive() {
    const tz = new Date().getTimezoneOffset();
    const res = await fetch("/api/live?tzOffsetMinutes=" + encodeURIComponent(tz));
    if (!res.ok) return;
    const d = await res.json();

    const hrEl = document.getElementById("live-hr");
    const hrSub = document.getElementById("live-hr-sub");
    const hrPills = document.getElementById("live-hr-pills");
    if (d.latestHeartRate) {
      hrEl.innerHTML = esc(d.latestHeartRate.value) + '<span>bpm</span>';
      hrSub.textContent = "Recorded " + timeAgo(d.latestHeartRate.timestamp) + " (" + new Date(d.latestHeartRate.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ")";
    } else {
      hrEl.innerHTML = '—<span>bpm</span>';
      hrSub.textContent = "No heart rate readings cached yet.";
    }
    if (d.todayHeartRate && d.todayHeartRate.count > 0) {
      hrPills.innerHTML =
        '<span class="stat-pill num">Low ' + d.todayHeartRate.min + '</span>' +
        '<span class="stat-pill num">Avg ' + d.todayHeartRate.avg + '</span>' +
        '<span class="stat-pill num">Peak ' + d.todayHeartRate.max + '</span>' +
        '<span class="stat-pill num">' + d.todayHeartRate.count + ' pts</span>';
    } else {
      hrPills.innerHTML = '<span class="stat-pill">Waiting for watch sync today</span>';
    }
    document.getElementById("live-hr-chart").innerHTML = hrAreaSvg(d.todayHeartRate ? d.todayHeartRate.points : []);

    const stepsTotal = d.todaySteps ? d.todaySteps.total : 0;
    const stepsGoal = d.todaySteps ? d.todaySteps.goal : 10000;
    document.getElementById("live-steps").innerHTML = esc(Number(stepsTotal).toLocaleString()) + '<span>steps</span>';
    document.getElementById("live-steps-sub").textContent = Math.round((stepsTotal / Math.max(stepsGoal, 1)) * 100) + "% of " + Number(stepsGoal).toLocaleString() + " goal · " + d.today;
    document.getElementById("live-steps-ring").innerHTML = activityRingsSvg(stepsTotal, d.todayActiveMinutes, d.todayCalories);
    document.getElementById("live-ring-legend").innerHTML =
      '<span><span class="ring-dot" style="background:#38bdf8"></span>Steps ' + Math.round((stepsTotal / 10000) * 100) + '%</span>' +
      '<span><span class="ring-dot" style="background:#34d399"></span>Active ' + (d.todayActiveMinutes ?? 0) + 'm / 30m</span>' +
      '<span><span class="ring-dot" style="background:#fbbf24"></span>Calories ' + (d.todayCalories ?? 0) + ' kcal</span>';
    document.getElementById("live-steps-chart").innerHTML = hourlyStepsSvg(d.todaySteps ? d.todaySteps.hourly : []);

    const minis = [
      { label: "Active Min", val: d.todayActiveMinutes, unit: "min", color: "#34d399" },
      { label: "Calories", val: d.todayCalories, unit: "kcal", color: "#fbbf24" },
      { label: "Floors", val: d.todayFloors, unit: "floors", color: "#10b981" },
      { label: "Resting HR", val: d.latestRestingHr ? d.latestRestingHr.value : null, unit: "bpm", color: "#fb7185" },
      { label: "Blood Oxygen", val: d.latestSpo2 ? d.latestSpo2.value : null, unit: "%", color: "#38bdf8" },
      { label: "Last Sleep", val: d.latestSleep ? d.latestSleep.value : null, unit: "min", color: "#a78bfa" },
    ];
    document.getElementById("live-mini-row").innerHTML = minis.map((m) => {
      const txt = m.val === null || m.val === undefined ? "—" : fmtNum(m.val, m.unit);
      const u = m.unit === "min" && m.val >= 90 ? "" : m.unit;
      return '<div class="mini-card"><div class="mini-head"><span class="mini-label">' + esc(m.label) + '</span><span style="width:8px;height:8px;border-radius:50%;background:' + m.color + '"></span></div>' +
        '<div class="mini-val num">' + esc(txt) + '<span>' + esc(u) + '</span></div></div>';
    }).join("");

    const badgeText = document.getElementById("live-badge-text");
    if (badgeText) badgeText.textContent = d.autoSyncSeconds > 0 ? "Live · Auto-sync " + d.autoSyncSeconds + "s" : "Live";
    const upd = document.getElementById("live-updated");
    if (upd) upd.textContent = d.lastSyncAt ? "Synced " + timeAgo(d.lastSyncAt) : "Not synced yet";
  }

  async function loadOverview() {
    const res = await fetch("/api/overview?days=" + currentDays);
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
      const color = COLOR_BY_TYPE[m.type] || "#38bdf8";
      const valText = fmtNum(m.latestValue, m.unit);
      const unitLabel = m.unit === "min" && m.latestValue >= 90 ? "" : m.unit;
      return '<div class="card">' +
        '<div class="card-head"><span class="card-title"><span style="width:7px;height:7px;border-radius:50%;background:' + color + '"></span>' + esc(m.label) + '</span><span class="card-date">' + esc(m.latestDate.slice(0, 10)) + '</span></div>' +
        '<div class="card-val num">' + esc(valText) + '<span>' + esc(unitLabel) + '</span></div>' +
        '<div class="card-stats num"><span>Avg ' + esc(fmtNum(m.average, m.unit)) + '</span><span>Min ' + esc(fmtNum(m.min, m.unit)) + '</span><span>Max ' + esc(fmtNum(m.max, m.unit)) + '</span></div>' +
        sparkSvg(m.daily, isBar, color) +
      '</div>';
    }).join("");
  }

  async function loadRecords() {
    const res = await fetch("/api/records");
    if (!res.ok) return;
    const data = await res.json();
    updatePills(data.syncStates);
    renderChart(data.records);
  }

  function renderChart(r) {
    const ab = document.getElementById("allergy-banner");
    if (r.allergies && r.allergies.length > 0) {
      ab.classList.remove("hidden");
      ab.innerHTML = "<strong>Allergies:</strong> " + r.allergies.map((a) => esc(a.substance) + (a.criticality ? " (" + esc(a.criticality) + ")" : "")).join(" · ");
    } else {
      ab.classList.add("hidden");
    }

    const demo = document.getElementById("patient-demographics");
    if (r.patient) {
      demo.innerHTML = "<strong>" + esc(r.patient.name || "Patient") + "</strong>" +
        (r.patient.birthDate ? " · DOB: " + esc(r.patient.birthDate) : "") +
        (r.patient.gender ? " · " + esc(r.patient.gender) : "");
    } else {
      demo.textContent = "No Epic / LiveWell patient record cached yet.";
    }

    const medsEl = document.getElementById("meds-wrap");
    if (!r.medications || r.medications.length === 0) {
      medsEl.innerHTML = '<div class="empty">No medications cached.</div>';
    } else {
      medsEl.innerHTML = "<table><thead><tr><th>Medication</th><th>Dose / Frequency</th><th>Status</th><th>Prescriber</th></tr></thead><tbody>" +
        r.medications.map((m) => "<tr><td><strong>" + esc(m.name) + "</strong></td><td>" + esc([m.dose, m.frequency].filter(Boolean).join(" · ") || "—") + '</td><td><span class="badge ' + (m.status === "active" ? "active" : "") + '">' + esc(m.status) + "</span></td><td>" + esc(m.prescriber || "—") + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const condsEl = document.getElementById("conds-wrap");
    if (!r.conditions || r.conditions.length === 0) {
      condsEl.innerHTML = '<div class="empty">No conditions cached.</div>';
    } else {
      condsEl.innerHTML = "<table><thead><tr><th>Condition</th><th>Status</th><th>Onset</th></tr></thead><tbody>" +
        r.conditions.map((c) => "<tr><td><strong>" + esc(c.display) + '</strong></td><td><span class="badge ' + (c.clinicalStatus === "active" ? "active" : "") + '">' + esc(c.clinicalStatus || "—") + "</span></td><td>" + esc(c.onsetDate || c.recordedDate || "—") + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const epicVitals = (r.vitals || []).filter((v) => v.attribution && v.attribution.source === "epic-fhir").slice(0, 40);
    const evEl = document.getElementById("epic-vitals-wrap");
    if (epicVitals.length === 0) {
      evEl.innerHTML = '<div class="empty">No Epic clinical vitals cached.</div>';
    } else {
      evEl.innerHTML = "<table><thead><tr><th>Vital / Observation</th><th>Value</th><th>Date</th></tr></thead><tbody>" +
        epicVitals.map((v) => {
          const val = v.components && v.components.length ? v.components.map((c) => c.label + ": " + c.value + " " + (c.unit || "")).join(" / ") : (v.value ?? "—") + " " + (v.unit || "");
          return "<tr><td>" + esc(v.label) + "</td><td><strong>" + esc(val.trim()) + "</strong></td><td>" + esc((v.effectiveDate || "").slice(0, 10)) + "</td></tr>";
        }).join("") +
        "</tbody></table>";
    }

    const immEl = document.getElementById("imm-wrap");
    if (!r.immunizations || r.immunizations.length === 0) {
      immEl.innerHTML = '<div class="empty">No immunizations cached.</div>';
    } else {
      immEl.innerHTML = "<table><thead><tr><th>Vaccine</th><th>Date</th><th>Status</th></tr></thead><tbody>" +
        r.immunizations.map((i) => "<tr><td>" + esc(i.vaccine) + "</td><td>" + esc(i.occurrenceDate || "—") + "</td><td>" + esc(i.status) + "</td></tr>").join("") +
        "</tbody></table>";
    }

    const notesEl = document.getElementById("notes-wrap");
    if (!r.notes || r.notes.length === 0) {
      notesEl.innerHTML = '<div class="empty">No visit notes cached.</div>';
    } else {
      notesEl.innerHTML = r.notes.map((n) =>
        '<div class="note-box"><div><strong>' + esc(n.title) + "</strong> · " + esc((n.date || "").slice(0, 10)) +
        (n.authors && n.authors.length ? " · " + esc(n.authors.join(", ")) : "") + "</div>" +
        (n.text ? '<div class="note-text">' + esc(n.text) + "</div>" : '<div class="empty">No inline text available.</div>') +
        "</div>"
      ).join("");
    }
  }

  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.tab;
      ["google", "chart", "search", "agents"].forEach((t) => {
        document.getElementById("view-" + t).classList.toggle("hidden", t !== target);
      });
    });
  });

  document.querySelectorAll(".range-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".range-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentDays = Number(btn.dataset.days);
      loadOverview();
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
      const res = await fetch("/api/search?q=" + encodeURIComponent(q));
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
    status.textContent = "Refreshing live...";
    try {
      const res = await fetch("/api/sync?mode=live", { method: "POST" });
      if (res.ok) {
        status.textContent = "Live vitals updated.";
        await Promise.all([loadLive(), loadOverview()]);
      } else {
        status.textContent = "Live refresh failed";
      }
    } catch {
      status.textContent = "Live refresh failed";
    } finally {
      liveSyncBtn.disabled = false;
    }
  });

  const syncBtn = document.getElementById("btn-sync");
  syncBtn.addEventListener("click", async () => {
    const status = document.getElementById("sync-status");
    syncBtn.disabled = true;
    status.textContent = "Syncing...";
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        status.textContent = data.error || "Sync unavailable";
      } else {
        const okCount = (data.summaries || []).filter((s) => s.ok).length;
        status.textContent = "Synced " + okCount + " source(s).";
        await Promise.all([loadLive(), loadOverview(), loadRecords()]);
      }
    } catch {
      status.textContent = "Sync failed";
    } finally {
      syncBtn.disabled = false;
    }
  });

  Promise.all([loadLive(), loadOverview(), loadRecords()]);
  setInterval(() => {
    if (!document.hidden) void loadLive();
  }, 30000);
})();
</script>
</body>
</html>`;
}
