/**
 * Local-only web browser dashboard for ChartBridge MCP.
 *
 * Served strictly over loopback (127.0.0.1) alongside `/mcp` so the user can view
 * everything from Google Health and Epic MyChart / LiveWell in a browser and connect
 * AI agents (Gemini, Claude, ChatGPT, Grok Bot, etc.) with zero cloud relays and
 * zero external network requests.
 */

export function renderLoginHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>ChartBridge — Sign In</title>
<style>
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0b1020; color: #e6ecf8; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  .card { width: 100%; max-width: 400px; background: #131a2e; border: 1px solid #263252; border-radius: 16px; padding: 28px; box-sizing: border-box; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  p { margin: 0 0 18px; font-size: 13px; color: #93a4c6; }
  input { width: 100%; padding: 10px 12px; border-radius: 10px; border: 1px solid #263252; background: #0b1020; color: #e6ecf8; font-size: 14px; box-sizing: border-box; margin-bottom: 12px; }
  button { width: 100%; padding: 10px 14px; border-radius: 10px; border: none; background: #0ea5e9; color: #041322; font-weight: 700; font-size: 14px; cursor: pointer; }
  .err { color: #f87171; font-size: 13px; margin-top: 10px; min-height: 18px; }
</style>
</head>
<body>
  <form class="card" id="login-form">
    <h1>ChartBridge</h1>
    <p>Enter your private ChartBridge access token to unlock your encrypted health dashboard.</p>
    <input type="password" id="token" placeholder="Access token" autocomplete="current-password" required />
    <button type="submit">Unlock Dashboard</button>
    <div class="err" id="err"></div>
  </form>
<script>
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = document.getElementById("err");
  err.textContent = "";
  const token = document.getElementById("token").value.trim();
  const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
  if (res.ok) { location.reload(); } else { err.textContent = "Invalid access token."; }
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
<title>ChartBridge — Local Health Dashboard</title>
<style>
  :root {
    --bg: #0b1020;
    --panel: #131a2e;
    --panel-2: #19223c;
    --border: #263252;
    --text: #e6ecf8;
    --muted: #93a4c6;
    --accent: #38bdf8;
    --accent-2: #34d399;
    --warn: #fbbf24;
    --danger: #f87171;
    --radius: 14px;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .wrap { max-width: 1180px; margin: 0 auto; padding: 24px 20px 64px; }
  header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 16px; padding-bottom: 18px; border-bottom: 1px solid var(--border);
  }
  .brand h1 { margin: 0; font-size: 22px; letter-spacing: -0.02em; }
  .brand p { margin: 4px 0 0; color: var(--muted); font-size: 13px; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px;
    border-radius: 999px; background: var(--panel); border: 1px solid var(--border);
    font-size: 12px; color: var(--muted);
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
  .dot.ok { background: var(--accent-2); }
  button {
    cursor: pointer; border: 1px solid var(--border); background: var(--panel-2);
    color: var(--text); border-radius: 10px; padding: 8px 14px; font-size: 13px; font-weight: 600;
  }
  button:hover { border-color: var(--accent); }
  button.primary { background: #0ea5e9; border-color: #0ea5e9; color: #041322; }
  button.primary:disabled { opacity: 0.55; cursor: wait; }
  .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0; }
  .tab {
    padding: 9px 16px; border-radius: 10px; background: var(--panel);
    border: 1px solid var(--border); color: var(--muted); font-weight: 600; font-size: 13px;
  }
  .tab.active { background: var(--panel-2); border-color: var(--accent); color: var(--text); }
  .banner {
    background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.25);
    border-radius: var(--radius); padding: 12px 16px; font-size: 13px; color: var(--muted);
    margin-bottom: 20px;
  }
  .banner.allergy {
    background: rgba(248, 113, 113, 0.1); border-color: rgba(248, 113, 113, 0.35); color: #fecaca;
  }
  .section-bar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 12px; margin-bottom: 14px;
  }
  .section-bar h2 { margin: 0; font-size: 17px; }
  .range-group { display: flex; gap: 6px; }
  .range-btn.active { border-color: var(--accent); color: var(--accent); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; }
  .card {
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 16px; display: flex; flex-direction: column; gap: 8px;
  }
  .card-head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
  .card-title { font-size: 13px; color: var(--muted); font-weight: 600; }
  .card-date { font-size: 11px; color: var(--muted); }
  .card-val { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; }
  .card-val span { font-size: 14px; font-weight: 500; color: var(--muted); margin-left: 4px; }
  .card-stats { display: flex; gap: 12px; font-size: 12px; color: var(--muted); }
  .spark { width: 100%; height: 48px; margin-top: 4px; }
  .panel {
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 16px; margin-bottom: 16px;
  }
  .panel h3 { margin: 0 0 12px; font-size: 15px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 12px; }
  tr:last-child td { border-bottom: none; }
  .badge {
    display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px;
    background: var(--panel-2); border: 1px solid var(--border); color: var(--muted);
  }
  .badge.active { border-color: rgba(52, 211, 153, 0.45); color: var(--accent-2); }
  .note-box {
    background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px;
    padding: 12px; margin-bottom: 10px;
  }
  .note-text { white-space: pre-wrap; font-size: 13px; color: var(--muted); margin-top: 8px; max-height: 240px; overflow-y: auto; }
  input[type="search"] {
    width: 100%; max-width: 460px; padding: 10px 14px; border-radius: 10px;
    border: 1px solid var(--border); background: var(--panel); color: var(--text); font-size: 14px;
  }
  pre {
    background: #090d1a; border: 1px solid var(--border); border-radius: 10px;
    padding: 12px; overflow-x: auto; font-size: 12px; color: #cbd5e1; margin: 8px 0 0;
  }
  .empty { color: var(--muted); font-size: 13px; padding: 12px 0; }
  .hidden { display: none; }
  .toast { font-size: 12px; color: var(--accent-2); }
  .live-header {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
    gap: 10px; margin-bottom: 14px;
  }
  .live-badge {
    display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600;
    color: var(--accent-2); background: rgba(52, 211, 153, 0.1); border: 1px solid rgba(52, 211, 153, 0.35);
    padding: 4px 10px; border-radius: 999px;
  }
  .pulse {
    width: 8px; height: 8px; border-radius: 50%; background: #f87171;
    animation: cb-pulse 1.6s infinite ease-in-out;
  }
  @keyframes cb-pulse {
    0%, 100% { transform: scale(0.9); opacity: 0.7; }
    50% { transform: scale(1.3); opacity: 1; }
  }
  .live-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; margin-bottom: 16px;
  }
  .live-card {
    background: linear-gradient(180deg, #16203a 0%, var(--panel) 100%);
    border: 1px solid var(--border); border-radius: 16px; padding: 18px;
  }
  .live-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
  .live-big { font-size: 40px; font-weight: 800; letter-spacing: -0.03em; line-height: 1.05; }
  .live-big span { font-size: 15px; font-weight: 600; color: var(--muted); margin-left: 5px; }
  .live-sub { font-size: 12px; color: var(--muted); margin-top: 6px; }
  .live-chart { width: 100%; height: 68px; margin-top: 12px; display: block; }
  .mini-row {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 24px;
  }
  .mini-card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px;
  }
  .mini-label { font-size: 11px; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
  .mini-val { font-size: 20px; font-weight: 700; margin-top: 4px; }
  .mini-val span { font-size: 12px; color: var(--muted); font-weight: 500; margin-left: 3px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="brand">
      <h1>ChartBridge</h1>
      <p>100% Local Encrypted Health Dashboard &amp; AI MCP Hub (Google Health + Epic MyChart / LiveWell)</p>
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
    <button class="tab active" data-tab="google">Google Health</button>
    <button class="tab" data-tab="chart">Medical Chart (LiveWell / Epic)</button>
    <button class="tab" data-tab="search">Search All Records</button>
    <button class="tab" data-tab="agents">Connect AI Agents</button>
  </nav>

  <div class="banner">
    <strong>Private &amp; read-only:</strong> Everything on this page is read straight from your encrypted SQLite cache. ChartBridge is not a medical device—always verify clinical decisions with a licensed professional.
  </div>

  <section id="view-google">
    <div class="live-header">
      <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
        <h2 style="margin:0; font-size:18px;">Live Today (Pixel Watch / Google Health)</h2>
        <span class="live-badge" id="live-badge"><span class="pulse"></span><span id="live-badge-text">Live · Auto-refreshing</span></span>
      </div>
      <span class="card-date" id="live-updated">Updating...</span>
    </div>
    <div class="live-grid">
      <div class="live-card">
        <div class="live-card-top">
          <div>
            <div class="card-title">Heart Rate</div>
            <div class="live-big" id="live-hr">—<span>bpm</span></div>
            <div class="live-sub" id="live-hr-sub">Waiting for today's readings...</div>
          </div>
          <div style="text-align:right;">
            <span class="badge" id="live-hr-range">Today: —</span>
          </div>
        </div>
        <div id="live-hr-chart"></div>
      </div>
      <div class="live-card">
        <div class="live-card-top">
          <div>
            <div class="card-title">Today's Steps</div>
            <div class="live-big" id="live-steps">—<span>steps</span></div>
            <div class="live-sub" id="live-steps-sub">Goal: 10,000 steps</div>
          </div>
          <div id="live-steps-ring"></div>
        </div>
        <div id="live-steps-chart"></div>
      </div>
    </div>
    <div class="mini-row" id="live-mini-row"></div>

    <div class="section-bar">
      <h2>Historical Trends</h2>
      <div class="range-group">
        <button class="range-btn" data-days="7">7 days</button>
        <button class="range-btn active" data-days="30">30 days</button>
        <button class="range-btn" data-days="90">90 days</button>
      </div>
    </div>
    <div id="google-grid" class="grid"></div>
    <div id="google-empty" class="panel empty hidden">No Google Health metrics cached for this window yet. Run <code>chartbridge-mcp auth google</code> and click <strong>Full Sync</strong>.</div>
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
      <input type="search" id="search-input" placeholder="Search medications, conditions, labs, vitals, allergies, visit notes..." />
    </div>
    <div id="search-results" class="panel empty">Type at least 2 characters to search your local encrypted cache.</div>
  </section>

  <section id="view-agents" class="hidden">
    <div class="panel">
      <h3>Connect Gemini, Claude, ChatGPT, Grok Bot &amp; Any MCP Agent</h3>
      <p style="color:var(--muted); font-size:13px; margin-top:0;">
        Your AI agents read the exact same encrypted local cache using 8 read-only tools and 4 built-in chart prompts (<code>summarize_chart</code>, <code>explain_medications_and_conditions</code>, <code>review_google_health_trends</code>, <code>prepare_doctor_visit</code>).
      </p>
      <div style="margin-bottom:12px;">
        <strong>Loopback Streamable HTTP MCP Endpoint (live right now):</strong>
        <pre id="mcp-url">${safeEndpoint}</pre>
      </div>
      <div style="margin-bottom:12px;">
        <strong>Desktop AI Client Config (Claude Desktop / Antigravity / Codex — stdio):</strong>
        <pre>{
  "mcpServers": {
    "chartbridge": {
      "command": "node",
      "args": ["/absolute/path/to/chartbridge-mcp/dist/index.js", "serve"]
    }
  }
}</pre>
      </div>
      <div>
        <strong>Suggested Prompts to Ask Your AI Agent:</strong>
        <ul style="color:var(--muted); font-size:13px; padding-left:18px;">
          <li>"Summarize my medical chart and highlight anything I should discuss with my doctor."</li>
          <li>"Explain my active medications and conditions in plain English."</li>
          <li>"Review my Google Health trends over the last 30 days (steps, sleep, resting heart rate, active minutes)."</li>
          <li>"Help me prepare a short list of questions for my next doctor's appointment."</li>
        </ul>
      </div>
    </div>
  </section>
</div>

<script>
(function () {
  let currentDays = 30;
  let cachedRecords = null;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fmtNum(v, unit) {
    if (v === undefined || v === null) return "—";
    if (unit === "min" && v >= 90) {
      const h = Math.floor(v / 60);
      const m = Math.round(v % 60);
      return h + "h " + m + "m";
    }
    return Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 });
  }

  function sparkSvg(daily, isBar) {
    if (!daily || daily.length === 0) return "";
    const vals = daily.map((d) => d.value);
    const max = Math.max(...vals, 1);
    const min = isBar ? 0 : Math.min(...vals);
    const span = Math.max(max - min, 1);
    const w = 220, h = 44, pad = 3;
    if (isBar) {
      const bw = Math.max(3, (w - pad * 2) / vals.length - 2);
      const rects = vals.map((v, i) => {
        const bh = Math.max(2, ((v - min) / span) * (h - pad * 2));
        const x = pad + i * ((w - pad * 2) / vals.length);
        const y = h - pad - bh;
        return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="#38bdf8" opacity="0.85"></rect>';
      }).join("");
      return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + rects + "</svg>";
    }
    const pts = vals.map((v, i) => {
      const x = pad + (vals.length === 1 ? (w - pad * 2) / 2 : (i / (vals.length - 1)) * (w - pad * 2));
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none"><polyline fill="none" stroke="#34d399" stroke-width="2.2" points="' + pts + '"></polyline></svg>';
  }

  function updatePills(syncStates) {
    const bySource = {};
    for (const s of syncStates || []) bySource[s.source] = s;
    const setPill = (id, label, state) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (state) {
        const when = new Date(state.lastSyncAt).toLocaleString();
        el.innerHTML = '<span class="dot ok"></span>' + esc(label) + ": synced " + esc(when);
      } else {
        el.innerHTML = '<span class="dot"></span>' + esc(label) + ": not synced";
      }
    };
    setPill("pill-google", "Google Health", bySource["google-health"]);
    setPill("pill-epic", "Epic / LiveWell", bySource["epic-fhir"]);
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
      const valText = fmtNum(m.latestValue, m.unit);
      const unitLabel = m.unit === "min" && m.latestValue >= 90 ? "" : m.unit;
      return '<div class="card">' +
        '<div class="card-head"><span class="card-title">' + esc(m.label) + '</span><span class="card-date">' + esc(m.latestDate.slice(0, 10)) + '</span></div>' +
        '<div class="card-val">' + esc(valText) + '<span>' + esc(unitLabel) + '</span></div>' +
        '<div class="card-stats"><span>Avg: ' + esc(fmtNum(m.average, m.unit)) + '</span><span>Min: ' + esc(fmtNum(m.min, m.unit)) + '</span><span>Max: ' + esc(fmtNum(m.max, m.unit)) + '</span></div>' +
        sparkSvg(m.daily, isBar) +
      '</div>';
    }).join("");
  }

  async function loadRecords() {
    const res = await fetch("/api/records");
    if (!res.ok) return;
    const data = await res.json();
    cachedRecords = data;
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

  const searchInput = document.getElementById("search-input");
  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    const out = document.getElementById("search-results");
    if (q.length < 2) {
      out.innerHTML = "Type at least 2 characters to search your local encrypted cache.";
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

  function stepsRingSvg(total, goal) {
    const pct = Math.min(1, total / Math.max(goal, 1));
    const r = 24, c = 2 * Math.PI * r;
    const offset = c * (1 - pct);
    return '<svg width="62" height="62" viewBox="0 0 62 62">' +
      '<circle cx="31" cy="31" r="' + r + '" fill="none" stroke="#263252" stroke-width="6"></circle>' +
      '<circle cx="31" cy="31" r="' + r + '" fill="none" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '" transform="rotate(-90 31 31)"></circle>' +
      '<text x="31" y="35" text-anchor="middle" fill="#e6ecf8" font-size="12" font-weight="700">' + Math.round(pct * 100) + '%</text>' +
      '</svg>';
  }

  function hrCurveSvg(points) {
    if (!points || points.length === 0) return '<div class="empty" style="padding:8px 0 0;">No intraday heart rate points recorded yet today.</div>';
    const vals = points.map((p) => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(max - min, 10);
    const w = 320, h = 64, pad = 5;
    const pts = vals.map((v, i) => {
      const x = pad + (vals.length === 1 ? (w - pad * 2) / 2 : (i / (vals.length - 1)) * (w - pad * 2));
      const y = h - pad - ((v - min) / span) * (h - pad * 2);
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    return '<svg class="live-chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<polyline fill="none" stroke="#f87171" stroke-width="2.4" stroke-linejoin="round" points="' + pts + '"></polyline></svg>';
  }

  function hourlyStepsSvg(hourly) {
    if (!hourly || hourly.length === 0) return "";
    const max = Math.max(...hourly.map((h) => h.steps), 100);
    const w = 320, h = 64, pad = 4;
    const stepW = (w - pad * 2) / 24;
    const bars = hourly.map((item, i) => {
      const bh = item.steps > 0 ? Math.max(3, (item.steps / max) * (h - pad * 2)) : 2;
      const x = pad + i * stepW + 1;
      const y = h - pad - bh;
      const fill = item.steps > 0 ? "#38bdf8" : "#263252";
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(2, stepW - 2.5).toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="2" fill="' + fill + '"></rect>';
    }).join("");
    return '<svg class="live-chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + bars + '</svg>';
  }

  async function loadLive() {
    const tz = new Date().getTimezoneOffset();
    const res = await fetch("/api/live?tzOffsetMinutes=" + encodeURIComponent(tz));
    if (!res.ok) return;
    const d = await res.json();

    const hrEl = document.getElementById("live-hr");
    const hrSub = document.getElementById("live-hr-sub");
    const hrRange = document.getElementById("live-hr-range");
    if (d.latestHeartRate) {
      hrEl.innerHTML = esc(d.latestHeartRate.value) + '<span>bpm</span>';
      hrSub.textContent = "Latest reading: " + timeAgo(d.latestHeartRate.timestamp) + " (" + new Date(d.latestHeartRate.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ")";
    } else {
      hrEl.innerHTML = '—<span>bpm</span>';
      hrSub.textContent = "No heart rate readings cached yet.";
    }
    if (d.todayHeartRate && d.todayHeartRate.count > 0) {
      hrRange.textContent = "Today: " + d.todayHeartRate.min + "–" + d.todayHeartRate.max + " bpm (avg " + d.todayHeartRate.avg + ")";
    } else {
      hrRange.textContent = "Today: —";
    }
    document.getElementById("live-hr-chart").innerHTML = hrCurveSvg(d.todayHeartRate ? d.todayHeartRate.points : []);

    const stepsTotal = d.todaySteps ? d.todaySteps.total : 0;
    const stepsGoal = d.todaySteps ? d.todaySteps.goal : 10000;
    document.getElementById("live-steps").innerHTML = esc(Number(stepsTotal).toLocaleString()) + '<span>steps</span>';
    document.getElementById("live-steps-sub").textContent = Math.round((stepsTotal / Math.max(stepsGoal, 1)) * 100) + "% of " + Number(stepsGoal).toLocaleString() + " daily goal (" + d.today + ")";
    document.getElementById("live-steps-ring").innerHTML = stepsRingSvg(stepsTotal, stepsGoal);
    document.getElementById("live-steps-chart").innerHTML = hourlyStepsSvg(d.todaySteps ? d.todaySteps.hourly : []);

    const minis = [
      { label: "Active Min (Today)", val: d.todayActiveMinutes, unit: "min" },
      { label: "Calories (Today)", val: d.todayCalories, unit: "kcal" },
      { label: "Floors (Today)", val: d.todayFloors, unit: "floors" },
      { label: "Resting HR", val: d.latestRestingHr ? d.latestRestingHr.value : null, unit: "bpm" },
      { label: "Blood Oxygen", val: d.latestSpo2 ? d.latestSpo2.value : null, unit: "%" },
      { label: "Last Sleep", val: d.latestSleep ? d.latestSleep.value : null, unit: "min" },
    ];
    document.getElementById("live-mini-row").innerHTML = minis.map((m) => {
      const txt = m.val === null || m.val === undefined ? "—" : fmtNum(m.val, m.unit);
      const u = m.unit === "min" && m.val >= 90 ? "" : m.unit;
      return '<div class="mini-card"><div class="mini-label">' + esc(m.label) + '</div><div class="mini-val">' + esc(txt) + '<span>' + esc(u) + '</span></div></div>';
    }).join("");

    const badgeText = document.getElementById("live-badge-text");
    if (badgeText) {
      badgeText.textContent = d.autoSyncSeconds > 0 ? "Live · Auto-sync every " + d.autoSyncSeconds + "s" : "Live · Manual sync";
    }
    const upd = document.getElementById("live-updated");
    if (upd) {
      upd.textContent = d.lastSyncAt ? "Last Google Health sync: " + timeAgo(d.lastSyncAt) : "Not synced yet";
    }
  }

  const liveSyncBtn = document.getElementById("btn-live-sync");
  liveSyncBtn.addEventListener("click", async () => {
    const status = document.getElementById("sync-status");
    liveSyncBtn.disabled = true;
    status.textContent = "Refreshing live vitals...";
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
