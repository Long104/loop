import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { html } from "hono/html";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";
import { getLoopDir } from "../utils/config.js";
import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { execa } from "execa";
import pc from "picocolors";

const PORT = 3784;

// ─── Helpers ────────────────────────────────────────────────────────────

function formatTime(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso + (iso.includes("Z") ? "" : "Z")).toLocaleString();
  } catch {
    return iso;
  }
}

function countByStatus(tasks: any[], status: string): number {
  return tasks.filter((t: any) => t.status === status).length;
}

// ─── App ────────────────────────────────────────────────────────────────

const app = new Hono();

// ─── API: Cancel task ──────────────────────────────────────────────────

app.post("/api/tasks/:id/cancel", async (c) => {
  const id = c.req.param("id");
  const task = dbService.getTask(id);
  if (!task) return c.json({ ok: false, error: "Task not found" }, 404);

  if (task.status === "running") {
    // Try to kill worker process
    const pidFile = join(getLoopDir(), "worker.pid");
    if (existsSync(pidFile)) {
      try {
        const pid = parseInt(readFileSync(pidFile, "utf-8").trim(), 10);
        await execa("kill", [String(pid)], { reject: false });
      } catch {}
    }
  }

  const ok = dbService.cancelTask(id);
  if (!ok) return c.json({ ok: false, error: "Could not cancel task" }, 400);
  return c.json({ ok: true });
});

// ─── API: Delete task ──────────────────────────────────────────────────

app.post("/api/tasks/:id/delete", async (c) => {
  const id = c.req.param("id");
  const ok = dbService.deleteTask(id);
  if (!ok) return c.json({ ok: false, error: "Task not found" }, 404);
  return c.json({ ok: true });
});

// ─── API: Tasks by status (for tab loading) ────────────────────────────

app.get("/api/tasks/:status", (c) => {
  const { status } = c.req.param();
  if (!["pending", "running", "done", "failed"].includes(status)) {
    return c.json({ ok: false, error: "Invalid status" }, 400);
  }
  const tasks = dbService.getTasksByStatus(status as any);
  return c.json({ ok: true, tasks });
});

// ─── API: DB info (postgres tab) ───────────────────────────────────────

app.get("/api/db", (c) => {
  const db = dbService.getDb();
  const tables = db.prepare(
    `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`
  ).all() as { name: string }[];

  const dbInfo = tables.map((t: { name: string }) => {
    const count = (db.prepare(`SELECT COUNT(*) as cnt FROM "${t.name}"`).get() as any).cnt;
    const cols = db.pragma(`table_info("${t.name}")`) as any[];
    return {
      name: t.name,
      rowCount: count,
      columns: cols.map((c: any) => ({
        name: c.name,
        type: c.type,
        notNull: !!c.notnull,
        pk: !!c.pk,
      })),
    };
  });

  return c.json({ ok: true, db: dbInfo });
});

// ─── Layout ────────────────────────────────────────────────────────────

const layout = (title: string, activeTab: string, content: any) => html`
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title} — Loop Dashboard</title>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #0f111a;
      --card: #161925;
      --border: #23283b;
      --text: #d8dee9;
      --muted: #6272a4;
      --accent: #00f0ff;
      --green: #50fa7b;
      --red: #ff5555;
      --yellow: #ffb86c;
      --purple: #bd93f9;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      padding: 1.5rem 2rem;
    }
    header {
      display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid var(--border); padding-bottom: 0.75rem; margin-bottom: 1.5rem;
    }
    h1 {
      font-size: 1.6rem; font-weight: 700;
      background: linear-gradient(45deg, var(--accent), #8be9fd);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent;
    }
    header .subtitle { font-size: 0.8rem; color: var(--muted); margin-top: 0.1rem; }

    /* Tabs */
    .tabs {
      display: flex; gap: 0.25rem; border-bottom: 1px solid var(--border); margin-bottom: 1.5rem;
    }
    .tab {
      padding: 0.6rem 1.2rem; cursor: pointer; font-size: 0.85rem; font-weight: 500;
      color: var(--muted); border-bottom: 2px solid transparent; transition: all 0.15s;
      user-select: none; background: none; border-top: none; border-left: none; border-right: none;
    }
    .tab:hover { color: var(--text); }
    .tab.active { color: var(--accent); border-bottom-color: var(--accent); }
    .tab .badge-count {
      display: inline-block; padding: 0.1rem 0.4rem; border-radius: 8px;
      font-size: 0.7rem; font-weight: 600; margin-left: 0.35rem;
      background: var(--border); color: var(--muted);
    }
    .tab.active .badge-count { background: rgba(0,240,255,0.15); color: var(--accent); }

    /* Tab content */
    .tab-content { display: none; }
    .tab-content.active { display: block; }

    /* Task table */
    .task-table {
      width: 100%; border-collapse: collapse; font-size: 0.85rem;
    }
    .task-table th {
      text-align: left; padding: 0.6rem 0.8rem;
      color: var(--muted); font-weight: 500;
      border-bottom: 1px solid var(--border);
    }
    .task-table td {
      padding: 0.6rem 0.8rem; border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
    .task-table tr:hover td { background: rgba(255,255,255,0.02); }

    .task-id { font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; color: var(--accent); }
    .task-desc { max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .task-dir { font-size: 0.7rem; color: var(--muted); font-family: 'JetBrains Mono', monospace; }

    /* Badges */
    .badge {
      display: inline-block; padding: 0.15rem 0.5rem; border-radius: 4px;
      font-size: 0.7rem; font-weight: 600; text-transform: uppercase;
    }
    .badge-pending { background: rgba(98,114,164,0.2); color: var(--muted); }
    .badge-running { background: rgba(255,184,108,0.2); color: var(--yellow); }
    .badge-done    { background: rgba(80,250,123,0.2); color: var(--green); }
    .badge-failed  { background: rgba(255,85,85,0.2); color: var(--red); }

    .prio-badge {
      display: inline-block; padding: 0.1rem 0.35rem; border-radius: 3px;
      font-size: 0.7rem; font-weight: 600; background: var(--border); color: var(--muted);
    }

    /* Buttons */
    .btn {
      display: inline-block; padding: 0.35rem 0.7rem; border-radius: 4px;
      font-size: 0.75rem; font-weight: 500; cursor: pointer; border: none;
      transition: opacity 0.15s; text-decoration: none;
    }
    .btn:hover { opacity: 0.8; }
    .btn-cancel { background: rgba(255,184,108,0.15); color: var(--yellow); border: 1px solid rgba(255,184,108,0.3); }
    .btn-delete { background: rgba(255,85,85,0.15); color: var(--red); border: 1px solid rgba(255,85,85,0.3); }
    .btn-view   { background: transparent; color: var(--muted); border: 1px solid var(--border); }
    .btn-retry  { background: rgba(80,250,123,0.1); color: var(--green); border: 1px solid rgba(80,250,123,0.2); }

    .btn-group { display: flex; gap: 0.3rem; }

    /* Stats cards */
    .stats-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 1rem; margin-bottom: 1.5rem;
    }
    .stat-card {
      background: var(--card); border: 1px solid var(--border); border-radius: 8px;
      padding: 1rem; text-align: center;
    }
    .stat-card .number { font-size: 2rem; font-weight: 700; }
    .stat-card .label { font-size: 0.75rem; color: var(--muted); margin-top: 0.25rem; text-transform: uppercase; }

    /* Postgres table info */
    .db-table-info {
      background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 1rem; margin-bottom: 1rem;
    }
    .db-table-info h3 { font-size: 1rem; margin-bottom: 0.5rem; color: var(--accent); }
    .db-table-info .row-count { font-size: 0.8rem; color: var(--muted); margin-bottom: 0.5rem; }
    .db-table-info table { font-size: 0.8rem; width: 100%; border-collapse: collapse; }
    .db-table-info th, .db-table-info td {
      padding: 0.3rem 0.6rem; text-align: left; border-bottom: 1px solid var(--border);
    }
    .db-table-info th { color: var(--muted); font-weight: 500; }
    .db-table-info code { font-family: 'JetBrains Mono', monospace; font-size: 0.75rem; }

    /* Detail page */
    .detail-pre {
      font-family: 'JetBrains Mono', monospace; background: #0b0c16;
      padding: 1rem; border-radius: 6px; border: 1px solid var(--border);
      font-size: 0.8rem; white-space: pre-wrap; color: #f8f8f2; overflow-x: auto;
      max-height: 70vh; overflow-y: auto;
    }
    .back-link { color: var(--accent); text-decoration: none; font-size: 0.85rem; }
    .back-link:hover { text-decoration: underline; }

    /* Empty state */
    .empty-state { text-align: center; padding: 3rem 1rem; color: var(--muted); font-size: 0.9rem; }

    /* Toast notification */
    .toast {
      position: fixed; bottom: 1.5rem; right: 1.5rem;
      padding: 0.75rem 1.25rem; border-radius: 6px; font-size: 0.85rem;
      z-index: 999; opacity: 0; transition: opacity 0.3s;
      background: var(--card); border: 1px solid var(--border); color: var(--text);
      box-shadow: 0 4px 20px rgba(0,0,0,0.4);
    }
    .toast.show { opacity: 1; }
    .toast.success { border-color: var(--green); }
    .toast.error { border-color: var(--red); }

    /* Responsive */
    @media (max-width: 768px) {
      body { padding: 1rem; }
      .tabs { flex-wrap: wrap; }
      .tab { padding: 0.5rem 0.8rem; font-size: 0.8rem; }
      .task-table { font-size: 0.75rem; }
      .task-table th:nth-child(4),
      .task-table td:nth-child(4) { display: none; }
    }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Loop Dashboard</h1>
      <div class="subtitle">v0.1.1 · port ${PORT}</div>
    </div>
  </header>

  <div class="tabs" id="tabs">
    <button class="tab ${activeTab === 'todo' ? 'active' : ''}" data-tab="todo" onclick="switchTab('todo')">
      📋 Todo<span class="badge-count" id="count-todo">0</span>
    </button>
    <button class="tab ${activeTab === 'running' ? 'active' : ''}" data-tab="running" onclick="switchTab('running')">
      ▶️ Running<span class="badge-count" id="count-running">0</span>
    </button>
    <button class="tab ${activeTab === 'done' ? 'active' : ''}" data-tab="done" onclick="switchTab('done')">
      ✅ Done<span class="badge-count" id="count-done">0</span>
    </button>
    <button class="tab ${activeTab === 'failed' ? 'active' : ''}" data-tab="failed" onclick="switchTab('failed')">
      ❌ Failed<span class="badge-count" id="count-failed">0</span>
    </button>
    <button class="tab ${activeTab === 'postgres' ? 'active' : ''}" data-tab="postgres" onclick="switchTab('postgres')">
      🗄️ Postgres
    </button>
    <button class="tab ${activeTab === 'stats' ? 'active' : ''}" data-tab="stats" onclick="switchTab('stats')">
      📊 Stats
    </button>
  </div>

  <main>
    ${content}
  </main>

  <div class="toast" id="toast"></div>

  <script>
    // ─── Tab switching ──────────────────────────────────────────────────
    let activeTab = "${activeTab}";

    function switchTab(tab) {
      activeTab = tab;
      document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
      document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
      document.querySelector('.tab[data-tab="' + tab + '"]')?.classList.add('active');
      const content = document.getElementById('tab-' + tab);
      if (content) content.classList.add('active');
      updateCounts();
    }

    // ─── Update counts ─────────────────────────────────────────────────
    function updateCounts() {
      const tabs = ['todo','running','done','failed'];
      tabs.forEach(s => {
        const el = document.getElementById('count-' + s);
        if (!el) return;
        const count = document.querySelectorAll('#tab-' + s + ' .task-row').length;
        el.textContent = count;
      });
    }

    // ─── Task actions (cancel / delete) ────────────────────────────────
    async function taskAction(id, action) {
      const btn = document.querySelector('[data-action="' + action + '"][data-id="' + id + '"]');
      if (btn) { btn.disabled = true; btn.textContent = '...'; }

      try {
        const res = await fetch('/api/tasks/' + id + '/' + action, { method: 'POST' });
        const data = await res.json();
        if (data.ok) {
          showToast(action === 'delete' ? 'Task deleted' : 'Task cancelled', 'success');
          // Remove row with animation
          const row = document.querySelector('[data-task-id="' + id + '"]');
          if (row) {
            row.style.transition = 'opacity 0.2s';
            row.style.opacity = '0';
            setTimeout(() => { row.remove(); updateCounts(); }, 200);
          }
        } else {
          showToast('Error: ' + data.error, 'error');
        }
      } catch (err) {
        showToast('Network error: ' + err.message, 'error');
      }
      if (btn) { btn.disabled = false; btn.textContent = action === 'delete' ? 'Delete' : 'Cancel'; }
    }

    // ─── Toast ─────────────────────────────────────────────────────────
    function showToast(msg, type) {
      const t = document.getElementById('toast');
      t.textContent = msg;
      t.className = 'toast ' + type + ' show';
      clearTimeout(t._hide);
      t._hide = setTimeout(() => { t.classList.remove('show'); }, 2500);
    }

    // ─── Auto-refresh for Todo and Running tabs ────────────────────────
    function refreshTab(tab) {
      if (activeTab !== tab && tab !== 'todo' && tab !== 'running') return;
      const content = document.getElementById('tab-' + tab);
      if (!content) return;
      const apiStatus = tab === 'todo' ? 'pending' : tab;
      fetch('/api/tasks/' + apiStatus)
        .then(r => r.json())
        .then(data => {
          if (!data.ok) return;
          renderTaskTable(tab, data.tasks);
          updateCounts();
        })
        .catch(() => {});
    }

    function renderTaskTable(tab, tasks) {
      const container = document.getElementById('tab-' + tab);
      if (!container) return;
      const status = tab === 'todo' ? 'pending' : tab;
      const table = buildTaskTable(tasks, status);
      container.innerHTML = table;
    }

    function buildTaskTable(tasks, status) {
      if (!tasks || tasks.length === 0) {
        return '<div class="empty-state">No ' + status + ' tasks.</div>';
      }

      const canCancel = status === 'pending' || status === 'running';
      const canDelete = true;
      const canView = true;

      let rows = '';
      for (const t of tasks) {
        const tid = t.id;
        const actions = '<div class="btn-group">' +
          (canCancel ? '<button class="btn btn-cancel" data-action="cancel" data-id="' + tid + '" onclick="taskAction(' + "'" + tid + "'" + ',' + "'" + 'cancel' + "'" + ')">Cancel</button>' : '') +
          (canDelete ? '<button class="btn btn-delete" data-action="delete" data-id="' + tid + '" onclick="taskAction(' + "'" + tid + "'" + ',' + "'" + 'delete' + "'" + ')">Delete</button>' : '') +
          (canView ? '<a href="/task/' + tid + '" class="btn btn-view">Logs</a>' : '') +
          '</div>';

        rows += '<tr class="task-row" data-task-id="' + tid + '">' +
          '<td><span class="task-id">' + tid + '</span></td>' +
          '<td><span class="badge badge-' + status + '">' + status + '</span></td>' +
          '<td><div class="task-desc" title="' + escHtml(t.task) + '">' + escHtml(t.task) + '</div><div class="task-dir">' + escHtml(t.directory || '') + '</div></td>' +
          '<td><span class="prio-badge">P' + (t.priority || 0) + '</span></td>' +
          '<td style="font-size:0.75rem;color:var(--muted)">' + formatTime(t.created_at) + '</td>' +
          '<td>' + actions + '</td>' +
          '</tr>';
      }

      return '<table class="task-table"><thead><tr>' +
        '<th>ID</th><th>Status</th><th>Task</th><th>Priority</th><th>Created</th><th>Actions</th>' +
        '</tr></thead><tbody>' + rows + '</tbody></table>';
    }

    // Auto-refresh intervals
    setInterval(() => refreshTab('todo'), 10000);
    setInterval(() => refreshTab('running'), 5000);

    // Start auto-refresh when page loads
    document.addEventListener('DOMContentLoaded', () => {
      updateCounts();
    });

    // ─── Postgres tab: load DB info ───────────────────────────────────
    document.querySelector('.tab[data-tab="postgres"]')?.addEventListener('click', function() {
      const container = document.getElementById('postgres-content');
      if (!container || container.dataset.loaded) return;
      container.dataset.loaded = 'true';
      container.innerHTML = '<p style="color:var(--muted)">Loading database info...</p>';
      fetch('/api/db')
        .then(r => r.json())
        .then(data => {
          if (!data.ok) { container.innerHTML = '<p style="color:var(--red)">Failed to load DB info.</p>'; return; }
          let html = '';
          for (const table of data.db) {
            html += '<div class="db-table-info">';
            html += '<h3>' + escHtml(table.name) + '</h3>';
            html += '<div class="row-count">' + table.rowCount + ' rows</div>';
            html += '<table><thead><tr><th>Column</th><th>Type</th><th>Not Null</th><th>PK</th></tr></thead><tbody>';
            for (const col of table.columns) {
              html += '<tr><td><code>' + escHtml(col.name) + '</code></td><td>' + escHtml(col.type) + '</td><td>' + (col.notNull ? '✅' : '—') + '</td><td>' + (col.pk ? '✅' : '—') + '</td></tr>';
            }
            html += '</tbody></table></div>';
          }
          container.innerHTML = html;
        })
        .catch(err => {
          container.innerHTML = '<p style="color:var(--red)">Error: ' + err.message + '</p>';
        });
    });

    // ─── Utility ───────────────────────────────────────────────────────
    function escHtml(s) {
      if (!s) return '';
      return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function formatTime(iso) {
      if (!iso) return '—';
      try {
        return new Date(iso + (iso.includes('Z') ? '' : 'Z')).toLocaleString();
      } catch { return iso; }
    }
  </script>
</body>
</html>
`;

// ─── Main page ──────────────────────────────────────────────────────────

app.get("/", (c) => {
  const all = dbService.getHistory();
  const pending = all.filter((t) => t.status === "pending");
  const running = all.filter((t) => t.status === "running");
  const done = all.filter((t) => t.status === "done");
  const failed = all.filter((t) => t.status === "failed");

  const pageContent = html`

    <!-- ─── Todo Tab ──────────────────────────────────────────────── -->
    <div class="tab-content ${c.req.query('tab') === 'running' ? '' : 'active'}" id="tab-todo">
      ${renderTaskTable(pending, "pending")}
    </div>

    <!-- ─── Running Tab ───────────────────────────────────────────── -->
    <div class="tab-content" id="tab-running">
      ${renderTaskTable(running, "running")}
    </div>

    <!-- ─── Done Tab ──────────────────────────────────────────────── -->
    <div class="tab-content" id="tab-done">
      ${renderTaskTable(done, "done")}
    </div>

    <!-- ─── Failed Tab ────────────────────────────────────────────── -->
    <div class="tab-content" id="tab-failed">
      ${renderTaskTable(failed, "failed")}
    </div>

    <!-- ─── Postgres Tab ──────────────────────────────────────────── -->
    <div class="tab-content" id="tab-postgres">
      <div id="postgres-content">
        <p style="color:var(--muted);margin-bottom:1rem;">Loading database info...</p>
      </div>
    </div>

    <!-- ─── Stats Tab ─────────────────────────────────────────────── -->
    <div class="tab-content" id="tab-stats">
      ${renderStats(all, pending, running, done, failed)}
    </div>
  `;

  return c.html(
    layout("Home", c.req.query("tab") || "todo", pageContent)
  );
});

// ─── Render helpers ─────────────────────────────────────────────────────

function renderTaskTable(tasks: any[], status: string) {
  if (tasks.length === 0) {
    return html`<div class="empty-state">No ${status} tasks.</div>`;
  }

  const canCancel = status === "pending" || status === "running";
  const canDelete = true;
  const canView = true;

  return html`
    <table class="task-table">
      <thead>
        <tr>
          <th>ID</th>
          <th>Status</th>
          <th>Task</th>
          <th>Priority</th>
          <th>Created</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${tasks.map((t: any) => html`
          <tr class="task-row" data-task-id="${t.id}">
            <td><span class="task-id">${t.id}</span></td>
            <td><span class="badge badge-${status}">${status}</span></td>
            <td>
              <div class="task-desc" title="${t.task}">${t.task}</div>
              ${t.directory ? html`<div class="task-dir">${t.directory}</div>` : ""}
            </td>
            <td><span class="prio-badge">P${t.priority || 0}</span></td>
            <td style="font-size:0.75rem;color:var(--muted)">${formatTime(t.created_at)}</td>
            <td>
              <div class="btn-group">
                ${canCancel ? html`<button class="btn btn-cancel" data-action="cancel" data-id="${t.id}" onclick="taskAction('${t.id}','cancel')">Cancel</button>` : ""}
                ${canDelete ? html`<button class="btn btn-delete" data-action="delete" data-id="${t.id}" onclick="taskAction('${t.id}','delete')">Delete</button>` : ""}
                ${canView ? html`<a href="/task/${t.id}" class="btn btn-view">Logs</a>` : ""}
              </div>
            </td>
          </tr>
        `)}
      </tbody>
    </table>
  `;
}

function renderStats(all: any[], pending: any[], running: any[], done: any[], failed: any[]) {
  // Worker PID check
  const pidFile = join(getLoopDir(), "worker.pid");
  const workerRunning = existsSync(pidFile);
  let workerPid = "—";
  if (workerRunning) {
    try {
      workerPid = readFileSync(pidFile, "utf-8").trim();
    } catch {}
  }

  // Worker log file size
  const logFile = join(getLoopDir(), "worker.log");
  let logSize = "—";
  if (existsSync(logFile)) {
    try {
      const bytes = statSync(logFile).size;
      logSize = bytes > 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
    } catch {}
  }

  return html`
    <div class="stats-grid">
      <div class="stat-card">
        <div class="number" style="color:var(--accent)">${all.length}</div>
        <div class="label">Total Tasks</div>
      </div>
      <div class="stat-card">
        <div class="number" style="color:var(--green)">${countByStatus(all, "done")}</div>
        <div class="label">Completed</div>
      </div>
      <div class="stat-card">
        <div class="number" style="color:var(--muted)">${countByStatus(all, "pending")}</div>
        <div class="label">Pending</div>
      </div>
      <div class="stat-card">
        <div class="number" style="color:var(--yellow)">${countByStatus(all, "running")}</div>
        <div class="label">Running</div>
      </div>
      <div class="stat-card">
        <div class="number" style="color:var(--red)">${countByStatus(all, "failed")}</div>
        <div class="label">Failed</div>
      </div>
      <div class="stat-card">
        <div class="number" style="color:${workerRunning ? "var(--green)" : "var(--muted)"}">
          ${workerRunning ? "🟢" : "🔴"}
        </div>
        <div class="label">Worker ${workerRunning ? "Running (PID: ${workerPid})" : "Offline"}</div>
      </div>
    </div>

    <div class="card" style="background:var(--card);border:1px solid var(--border);border-radius:8px;padding:1rem;">
      <h2 style="font-size:1rem;margin-bottom:0.75rem;">Details</h2>
      <table style="font-size:0.85rem;width:100%;border-collapse:collapse;">
        <tr><td style="padding:0.4rem 0;color:var(--muted)">Log file</td><td style="padding:0.4rem 0">${logFile}</td></tr>
        <tr><td style="padding:0.4rem 0;color:var(--muted)">Log size</td><td style="padding:0.4rem 0">${logSize}</td></tr>
        <tr><td style="padding:0.4rem 0;color:var(--muted)">Database</td><td style="padding:0.4rem 0;font-family:'JetBrains Mono',monospace;font-size:0.75rem;">${join(getLoopDir(), "loop.db")}</td></tr>
      </table>
    </div>
  `;
}

// ─── Task Detail Page ───────────────────────────────────────────────────

app.get("/task/:id", (c) => {
  const id = c.req.param("id");
  const task = dbService.getTask(id);

  if (!task) {
    return c.html(layout("Not Found", "todo", html`<h3>Task not found</h3>`));
  }

  const pageContent = html`
    <div style="margin-bottom:1rem;">
      <a href="/?tab=${task.status === "pending" ? "todo" : task.status === "running" ? "running" : task.status === "done" ? "done" : "failed"}" class="back-link">← Back</a>
    </div>
    <div style="background:var(--card);border:1px solid var(--border);border-radius:8px;padding:1.5rem;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:1.5rem;border-bottom:1px solid var(--border);padding-bottom:1rem;">
        <div style="flex:1;min-width:0;">
          <h2 style="margin-bottom:0.3rem;font-size:1.1rem;">${task.task}</h2>
          <p style="font-size:0.8rem;color:var(--muted);">
            ID: <code style="color:var(--accent);font-family:'JetBrains Mono',monospace;">${task.id}</code>
            · Status: <span class="badge badge-${task.status}">${task.status}</span>
            · Priority: <span class="prio-badge">P${task.priority || 0}</span>
            · Project: <strong>${task.project}</strong>
          </p>
        </div>
        <div style="text-align:right;font-size:0.8rem;color:var(--muted);flex-shrink:0;margin-left:1rem;">
          <div>Created: ${formatTime(task.created_at)}</div>
          <div>Started: ${formatTime(task.started_at)}</div>
          <div>Finished: ${formatTime(task.finished_at)}</div>
          ${task.exit_code !== null && task.exit_code !== undefined ? html`<div>Exit code: <code>${task.exit_code}</code></div>` : ""}
        </div>
      </div>
      <h3 style="font-size:0.9rem;margin-bottom:0.5rem;color:var(--muted);">Execution Logs</h3>
      <pre class="detail-pre">${task.output || "No execution logs recorded yet."}</pre>
    </div>
  `;

  return c.html(layout(task.id, "todo", pageContent));
});

// ─── Postgres tab JSON endpoint + initial load ─────────────────────────

// The postgres tab loads via JS fetch on first click
// We also serve the initial HTML for server-rendered fallback

// ─── Start server ───────────────────────────────────────────────────────

export async function serveCommand(): Promise<void> {
  logger.info(`Starting dashboard server on ${pc.bold(`http://localhost:${PORT}`)}...`);

  serve({
    fetch: app.fetch,
    port: PORT,
  });
}
