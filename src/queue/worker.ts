import { dbService } from "../db/index.js";
import { executePipeline } from "../pipeline/executor.js";
import { logger } from "../utils/logger.js";
import { join, dirname } from "node:path";
import { getLoopDir, readConfig } from "../utils/config.js";
import { writeFileSync, unlinkSync, readdirSync, rmSync, existsSync } from "node:fs";
import { homedir } from "node:os";

const LOOP_DIR = getLoopDir();

/**
 * Parse --index from argv. Defaults to 0.
 */
function parseWorkerIndex(): number {
  const idx = process.argv.indexOf("--index");
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return parseInt(process.argv[idx + 1], 10) || 0;
  }
  return 0;
}

const WORKER_INDEX = parseWorkerIndex();
const PID_FILE = join(LOOP_DIR, `worker.${WORKER_INDEX}.pid`);

// ─── Startup: clean stale worktrees ────────────────────────────────────
//
// If the worker was killed mid-task, the Git worktree created by
// executePipeline() will be orphaned. Scan and clean any that remain.
//
// Worktrees are created as siblings of the target directory, so we scan:
//   1. $HOME — for worktrees created relative to ~
//   2. Known workspace roots that commonly serve as worktree parents
//
async function cleanStaleWorktrees(): Promise<void> {
  // Directories to scan for orphaned worktrees
  const scanDirs: string[] = [homedir()];

  // Discover sibling directories of known git repos under ~/satori/
  const satoriDir = join(homedir(), "satori");
  if (existsSync(satoriDir)) {
    scanDirs.push(satoriDir);
  }

  for (const scanDir of scanDirs) {
    try {
      const entries = readdirSync(scanDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.includes("-worktree-loop-task-")) {
          const fullPath = join(scanDir, entry.name);
          logger.info(`Cleaning stale worktree: ${fullPath}`, "worker");
          try {
            rmSync(fullPath, { recursive: true, force: true });
          } catch {
            // If removal fails (e.g. busy), skip
          }
        }
      }
    } catch {
      // If directory is not readable, skip
    }
  }
}

async function runWorker() {
  logger.info(`Loop Worker #${WORKER_INDEX} daemon started.`, "worker");

  // Write PID file
  writeFileSync(PID_FILE, process.pid.toString(), "utf-8");

  // Reset any stale "running" tasks from previous crashes
  dbService.resetStaleTasks();

  // Clean any stale Git worktrees left from prior killed runs
  await cleanStaleWorktrees();

  // ─── Graceful shutdown ──────────────────────────────────────────────
  //
  let shuttingDown = false;
  let inFlightTask: Promise<void> | null = null;

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Shutdown signal received for worker #${WORKER_INDEX}. Waiting for in-flight task...`, "worker");

    try {
      unlinkSync(PID_FILE);
    } catch {}

    if (inFlightTask) {
      const timeout = new Promise<void>((_, reject) =>
        setTimeout(() => reject(new Error("Timed out waiting for in-flight task")), 30_000)
      );
      await Promise.race([inFlightTask, timeout]).catch((err) => {
        logger.warn(`In-flight task did not finish in time: ${err}`, "worker");
      });
    }

    logger.info(`Loop Worker #${WORKER_INDEX} stopped.`, "worker");
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  const config = readConfig();

  // ─── Main loop ──────────────────────────────────────────────────────
  while (!shuttingDown) {
    try {
      const database = dbService.getDb();

      // Use IMMEDIATE transaction to prevent race conditions between workers
      const currentTask = database.transaction(() => {
        const pending = dbService.getPendingTasks();
        if (pending.length > 0) {
          const task = pending[0];
          dbService.updateTaskStatus(task.id, "running");
          return task;
        }
        return null;
      }).immediate();

      if (currentTask && !shuttingDown) {
        logger.info(`[Worker #${WORKER_INDEX}] Popped task: ${currentTask.id} ("${currentTask.task}")`, "worker");

        const cwd = currentTask.directory && currentTask.directory.trim().length > 0 ? currentTask.directory : undefined;

        inFlightTask = (async () => {
          const result = await executePipeline(currentTask.task, undefined, cwd, true);

          if (result.success) {
            dbService.updateTaskStatus(currentTask.id, "done", {
              exitCode: result.exitCode,
              output: result.output,
            });
            dbService.addResult({
              id: "res_" + Math.random().toString(36).substring(2, 11),
              task_id: currentTask.id,
              agent: result.agentUsed,
              skills_used: JSON.stringify(result.skillsUsed),
              exit_code: result.exitCode ?? null,
              output_summary: result.feedback,
              files_changed: null,
            });
            logger.info(`[Worker #${WORKER_INDEX}] [${currentTask.id}] Completed successfully!`, "worker");
          } else {
            dbService.updateTaskStatus(currentTask.id, "failed", {
              exitCode: result.exitCode,
              output: result.output,
            });
            logger.error(`[Worker #${WORKER_INDEX}] [${currentTask.id}] Failed: ${result.feedback}`, "worker");
          }
        })();

        await inFlightTask;
        inFlightTask = null;
      }
    } catch (err) {
      logger.error(`[Worker #${WORKER_INDEX}] Worker error: ${String(err)}`, "worker");
      inFlightTask = null;
    }

    // Poll every 2 seconds (only if not shutting down)
    if (!shuttingDown) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

runWorker().catch((err) => {
  logger.error(`[Worker #${WORKER_INDEX}] Fatal worker crash: ${String(err)}`, "worker");
  process.exit(1);
});
