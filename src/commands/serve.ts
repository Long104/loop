import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { html } from "hono/html";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";
import pc from "picocolors";

export async function serveCommand(): Promise<void> {
  const app = new Hono();
  const port = 3784;

  // Global layout wrapper
  const layout = (title: string, content: any) => html`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="refresh" content="5">
        <title>${title} — Loop Dashboard</title>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
        <style>
          :root {
            --bg-color: #0f111a;
            --card-bg: #161925;
            --border-color: #23283b;
            --text-color: #d8dee9;
            --text-muted: #6272a4;
            --accent-color: #00f0ff;
            --success-color: #50fa7b;
            --error-color: #ff5555;
            --warning-color: #ffb86c;
          }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body {
            font-family: 'Inter', sans-serif;
            background-color: var(--bg-color);
            color: var(--text-color);
            line-height: 1.6;
            padding: 2rem;
          }
          header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 2rem;
            border-bottom: 1px solid var(--border-color);
            padding-bottom: 1rem;
          }
          h1 {
            font-size: 1.8rem;
            font-weight: 700;
            background: linear-gradient(45deg, var(--accent-color), #8be9fd);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
          }
          .nav-links a {
            color: var(--text-muted);
            text-decoration: none;
            margin-left: 1.5rem;
            font-size: 0.95rem;
            transition: color 0.2s;
          }
          .nav-links a:hover, .nav-links a.active {
            color: var(--accent-color);
          }
          .grid {
            display: grid;
            grid-template-columns: 1fr;
            gap: 1.5rem;
          }
          @media (min-width: 768px) {
            .grid { grid-template-columns: 3fr 1fr; }
          }
          .card {
            background-color: var(--card-bg);
            border: 1px solid var(--border-color);
            border-radius: 8px;
            padding: 1.5rem;
            box-shadow: 0 4px 12px rgba(0,0,0,0.3);
          }
          .card h2 {
            font-size: 1.2rem;
            margin-bottom: 1rem;
            font-weight: 600;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.9rem;
          }
          th, td {
            text-align: left;
            padding: 0.8rem;
            border-bottom: 1px solid var(--border-color);
          }
          th {
            color: var(--text-muted);
            font-weight: 500;
          }
          .badge {
            display: inline-block;
            padding: 0.2rem 0.5rem;
            border-radius: 4px;
            font-size: 0.75rem;
            font-weight: 600;
            text-transform: uppercase;
          }
          .badge-pending { background-color: rgba(98, 114, 164, 0.2); color: var(--text-muted); }
          .badge-running { background-color: rgba(255, 184, 108, 0.2); color: var(--warning-color); }
          .badge-done { background-color: rgba(80, 250, 123, 0.2); color: var(--success-color); }
          .badge-failed { background-color: rgba(255, 85, 85, 0.2); color: var(--error-color); }
          
          pre {
            font-family: 'JetBrains Mono', monospace;
            background-color: #0b0c16;
            padding: 1rem;
            border-radius: 6px;
            overflow-x: auto;
            border: 1px solid var(--border-color);
            font-size: 0.85rem;
            white-space: pre-wrap;
            color: #f8f8f2;
          }
          .btn {
            display: inline-block;
            background-color: var(--accent-color);
            color: #000;
            padding: 0.5rem 1rem;
            border-radius: 4px;
            text-decoration: none;
            font-weight: 600;
            font-size: 0.85rem;
            transition: opacity 0.2s;
          }
          .btn:hover { opacity: 0.9; }
        </style>
      </head>
      <body>
        <header>
          <h1>Loop Dashboard</h1>
          <div class="nav-links">
            <a href="/" class="active">Queue & History</a>
          </div>
        </header>
        <main>
          ${content}
        </main>
      </body>
    </html>
  `;

  // Main page: Queue and History
  app.get("/", (c) => {
    const history = dbService.getHistory();
    const pending = history.filter((t) => t.status === "pending");
    const running = history.filter((t) => t.status === "running");
    const completed = history.filter((t) => t.status === "done" || t.status === "failed");

    const pageContent = html`
      <div class="grid">
        <div class="card">
          <h2>Task History & Queue</h2>
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Project & Directory</th>
                <th>Task</th>
                <th>Status</th>
                <th>Created At</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${history.map(
                (task: any) => html`
                  <tr>
                    <td><code style="color: var(--accent-color); font-family: 'JetBrains Mono';">${task.id}</code></td>
                    <td>
                      <strong>${task.project}</strong><br>
                      <small style="color: var(--text-muted); font-family: 'JetBrains Mono'; font-size: 0.72rem; display: block; margin-top: 0.15rem;">${task.directory || "—"}</small>
                    </td>
                    <td>${task.task}</td>
                    <td>
                      <span class="badge badge-${task.status}">${task.status}</span>
                    </td>
                    <td>${task.created_at ? new Date(task.created_at + (task.created_at.includes("Z") ? "" : "Z")).toLocaleString() : "—"}</td>
                    <td>
                      <a href="/task/${task.id}" class="btn" style="background-color: transparent; border: 1px solid var(--border-color); color: var(--text-color);">View Logs</a>
                    </td>
                  </tr>
                `
              )}
              ${
                history.length === 0
                  ? html`<tr><td colspan="6" style="text-align: center; color: var(--text-muted);">No tasks in history.</td></tr>`
                  : ""
              }
            </tbody>
          </table>
        </div>
        <div>
          <div class="card" style="margin-bottom: 1.5rem;">
            <h2>Worker Stats</h2>
            <div style="margin-bottom: 0.8rem;">
              <span style="color: var(--text-muted);">Running Tasks:</span>
              <strong style="float: right; color: var(--warning-color);">${running.length}</strong>
            </div>
            <div style="margin-bottom: 0.8rem;">
              <span style="color: var(--text-muted);">Pending Tasks:</span>
              <strong style="float: right; color: var(--accent-color);">${pending.length}</strong>
            </div>
            <div>
              <span style="color: var(--text-muted);">Completed Tasks:</span>
              <strong style="float: right; color: var(--success-color);">${completed.length}</strong>
            </div>
          </div>
        </div>
      </div>
    `;

    return c.html(layout("Home", pageContent));
  });

  // Task Details / Logs page
  app.get("/task/:id", (c) => {
    const id = c.req.param("id");
    const task = dbService.getTask(id);

    if (!task) {
      return c.html(layout("Error", html`<h3>Task not found</h3>`));
    }

    const pageContent = html`
      <div style="margin-bottom: 1rem;">
        <a href="/" style="color: var(--accent-color); text-decoration: none; font-size: 0.9rem;">← Back to Queue</a>
      </div>
      <div class="card">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1.5rem; border-bottom: 1px solid var(--border-color); padding-bottom: 1rem;">
          <div>
            <h2 style="margin-bottom: 0.3rem;">Task: "${task.task}"</h2>
            <p style="font-size: 0.85rem; color: var(--text-muted);">
              ID: <code>${task.id}</code> | Project: <strong>${task.project}</strong> | Status: <span class="badge badge-${task.status}">${task.status}</span>
            </p>
          </div>
          <div>
            <p style="font-size: 0.85rem; color: var(--text-muted); text-align: right;">
              Created: ${task.created_at ? new Date(task.created_at + (task.created_at.includes("Z") ? "" : "Z")).toLocaleString() : "—"}<br>
              Finished: ${task.finished_at ? new Date(task.finished_at + (task.finished_at.includes("Z") ? "" : "Z")).toLocaleString() : "—"}
            </p>
          </div>
        </div>
        <h3>Execution Logs</h3>
        <div style="margin-top: 1rem;">
          <pre>${task.output || "No execution logs recorded yet."}</pre>
        </div>
      </div>
    `;

    return c.html(layout(`Task ${id}`, pageContent));
  });

  logger.info(`Starting dashboard server on ${pc.bold(`http://localhost:${port}`)}...`);
  
  serve({
    fetch: app.fetch,
    port: port
  });
}
