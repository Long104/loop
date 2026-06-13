import Database from "better-sqlite3";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { getLoopDir } from "../utils/config.js";
import { logger } from "../utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;

  const loopDir = getLoopDir();
  if (!existsSync(loopDir)) {
    mkdirSync(loopDir, { recursive: true });
  }

  const dbPath = join(loopDir, "loop.db");
  db = new Database(dbPath);
  
  // Enable foreign keys and WAL mode for concurrency
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");

  // Run schema initialization
  try {
    const schemaPath = join(__dirname, "schema.sql");
    const schema = readFileSync(schemaPath, "utf-8");
    db.exec(schema);
    
    // Migration: ensure 'directory' column exists in 'tasks' table
    const tableInfo = db.pragma("table_info(tasks)") as any[];
    const hasDirectory = tableInfo.some((col) => col.name === "directory");
    if (!hasDirectory) {
      db.exec("ALTER TABLE tasks ADD COLUMN directory TEXT NOT NULL DEFAULT ''");
      logger.info("Migrated database: added 'directory' column to 'tasks' table.", "db");
    }
    
    logger.debug("Database schema initialized successfully.", "db");
  } catch (err) {
    logger.error(`Database schema initialization failed: ${String(err)}`, "db");
    throw err;
  }

  return db;
}

export interface TaskRow {
  id: string;
  project: string;
  directory: string;
  task: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  priority: number;
  created_at?: string;
  started_at?: string | null;
  finished_at?: string | null;
  exit_code?: number | null;
  output?: string | null;
}

export interface ResultRow {
  id: string;
  task_id: string;
  agent: string;
  skills_used: string; // JSON string
  exit_code: number | null;
  output_summary: string | null;
  files_changed: string | null; // JSON string
  created_at?: string;
}

export const dbService = {
  getDb,

  addTask(task: Omit<TaskRow, 'created_at' | 'status' | 'started_at' | 'finished_at' | 'exit_code' | 'output'>): void {
    const database = getDb();
    const stmt = database.prepare(`
      INSERT INTO tasks (id, project, directory, task, status, priority)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `);
    stmt.run(task.id, task.project, task.directory, task.task, task.priority);
  },

  updateTaskStatus(id: string, status: TaskRow['status'], extra?: { exitCode?: number | null, output?: string }): void {
    const database = getDb();
    const now = new Date().toISOString();
    
    if (status === 'running') {
      const stmt = database.prepare(`
        UPDATE tasks SET status = ?, started_at = ? WHERE id = ?
      `);
      stmt.run(status, now, id);
    } else if (status === 'done' || status === 'failed') {
      const stmt = database.prepare(`
        UPDATE tasks SET status = ?, finished_at = ?, exit_code = ?, output = ? WHERE id = ?
      `);
      stmt.run(status, now, extra?.exitCode ?? null, extra?.output ?? null, id);
    } else {
      const stmt = database.prepare(`
        UPDATE tasks SET status = ? WHERE id = ?
      `);
      stmt.run(status, id);
    }
  },

  addResult(result: Omit<ResultRow, 'created_at'>): void {
    const database = getDb();
    const stmt = database.prepare(`
      INSERT INTO results (id, task_id, agent, skills_used, exit_code, output_summary, files_changed)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      result.id,
      result.task_id,
      result.agent,
      result.skills_used,
      result.exit_code,
      result.output_summary,
      result.files_changed
    );
  },

  getTask(id: string): TaskRow | undefined {
    const database = getDb();
    const stmt = database.prepare(`SELECT * FROM tasks WHERE id = ?`);
    return stmt.get(id) as TaskRow | undefined;
  },

  getPendingTasks(): TaskRow[] {
    const database = getDb();
    const stmt = database.prepare(`SELECT * FROM tasks WHERE status = 'pending' ORDER BY priority DESC, created_at ASC`);
    return stmt.all() as TaskRow[];
  },

  getHistory(): TaskRow[] {
    const database = getDb();
    const stmt = database.prepare(`SELECT * FROM tasks ORDER BY created_at DESC`);
    return stmt.all() as TaskRow[];
  },

  /**
   * Reset any tasks stuck in "running" status (from a previous crash/kill) to "failed".
   * Call this on worker boot and before any run command to prevent stale locks.
   */
  resetStaleTasks(): void {
    const database = getDb();
    const now = new Date().toISOString();
    const result = database.prepare(
      `UPDATE tasks SET status = 'failed', finished_at = ?, output = 'Reset: process was killed before completion' WHERE status = 'running'`
    ).run(now);
    if (result.changes > 0) {
      logger.info(`Reset ${result.changes} stale running task(s) to failed`, "db");
    }
  },

  /**
   * Delete a task from the database entirely.
   */
  deleteTask(id: string): boolean {
    const database = getDb();
    const result = database.prepare(`DELETE FROM tasks WHERE id = ?`).run(id);
    if (result.changes === 0) {
      logger.warn(`Task not found for deletion: ${id}`, "db");
      return false;
    }
    logger.info(`Deleted task: ${id}`, "db");
    return true;
  },

  /**
   * Cancel a task: set status to 'failed' with a cancellation reason.
   * Running tasks get killed by the worker separately.
   */
  cancelTask(id: string): boolean {
    const database = getDb();
    const now = new Date().toISOString();
    const task = database.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id) as TaskRow | undefined;
    if (!task) {
      logger.warn(`Task not found for cancellation: ${id}`, "db");
      return false;
    }
    const result = database.prepare(
      `UPDATE tasks SET status = 'failed', finished_at = ?, output = 'Cancelled by user' WHERE id = ? AND status IN ('pending', 'running')`
    ).run(now, id);
    if (result.changes === 0) {
      logger.warn(`Task ${id} is already in a final state (${task.status}), cannot cancel`, "db");
      return false;
    }
    logger.info(`Cancelled task: ${id}`, "db");
    return true;
  },

  /**
   * Search pending tasks by keyword (for duplicate detection in loop add).
   */
  searchPendingTasks(query: string): TaskRow[] {
    const database = getDb();
    const stmt = database.prepare(
      `SELECT * FROM tasks WHERE status = 'pending' AND task LIKE ? ORDER BY priority DESC, created_at ASC`
    );
    return stmt.all(`%${query}%`) as TaskRow[];
  },

  /**
   * Get tasks filtered by status, ordered by creation date descending.
   */
  getTasksByStatus(status: TaskRow['status']): TaskRow[] {
    const database = getDb();
    const stmt = database.prepare(
      `SELECT * FROM tasks WHERE status = ? ORDER BY created_at DESC`
    );
    return stmt.all(status) as TaskRow[];
  }
};
