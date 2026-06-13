import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, unlinkSync, openSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getLoopDir, readConfig } from "../utils/config.js";
import { logger } from "../utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const LOOP_DIR = getLoopDir();
const POOL_FILE = join(LOOP_DIR, "pool.json");

export interface PoolState {
  pids: number[];
  count: number;
  started_at: string;
}

/**
 * Resolve the tsx binary — try local project node_modules first,
 * fall back to npx.
 */
function resolveTsxBin(): { bin: string; args: string[] } {
  const projectRoot = resolve(__dirname, "..", "..");
  const localTsx = join(projectRoot, "node_modules", ".bin", "tsx");
  if (existsSync(localTsx)) {
    return { bin: localTsx, args: [] };
  }
  return { bin: "npx", args: ["tsx"] };
}

/**
 * Start the worker pool with `count` workers.
 * Each worker is a forked process running worker.ts with --index.
 */
export async function startPool(count?: number): Promise<void> {
  const config = readConfig();
  const workerCount = count ?? config.workers ?? 3;

  // Check if pool is already running
  if (existsSync(POOL_FILE)) {
    const state = readPoolState();
    if (state && state.pids.length > 0) {
      const alive = state.pids.filter((pid) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      });
      if (alive.length > 0) {
        logger.warn(`Worker pool is already running with ${alive.length} worker(s) (PIDs: ${alive.join(", ")})`);
        return;
      }
    }
    // Stale pool file — clean it
    unlinkSync(POOL_FILE);
  }

  logger.info(`Starting worker pool with ${workerCount} worker(s)...`);

  const workerPath = join(__dirname, "worker.ts");
  const logFile = join(LOOP_DIR, "worker.log");
  const logFd = openSync(logFile, "a");

  const { bin, args: tsxArgs } = resolveTsxBin();
  const pids: number[] = [];

  for (let i = 0; i < workerCount; i++) {
    const child = spawn(bin, [...tsxArgs, workerPath, "--index", String(i)], {
      detached: true,
      stdio: ["ignore", logFd, logFd],
    });

    child.unref();
    pids.push(child.pid!);
    logger.info(`  Worker #${i} spawned (PID: ${child.pid})`);
  }

  // Write pool state
  const state: PoolState = {
    pids,
    count: workerCount,
    started_at: new Date().toISOString(),
  };
  writeFileSync(POOL_FILE, JSON.stringify(state, null, 2), "utf-8");

  logger.info(`Worker pool started. ${workerCount} worker(s) running. PIDs: [${pids.join(", ")}]`);
  logger.info(`Worker logs redirected to: ${logFile}`);
}

/**
 * Stop the entire worker pool — kill all worker processes.
 */
export async function stopPool(): Promise<void> {
  if (!existsSync(POOL_FILE)) {
    // Fallback: try individual PID files
    const stopped = await stopIndividualWorkers();
    if (!stopped) {
      logger.warn("Worker pool is not running (no pool file found).");
    }
    return;
  }

  const state = readPoolState();
  if (!state) {
    logger.warn("Worker pool is not running (invalid pool file).");
    return;
  }

  logger.info(`Stopping worker pool (${state.pids.length} worker(s))...`);

  for (const pid of state.pids) {
    try {
      process.kill(pid, "SIGTERM");
      logger.info(`  Sent SIGTERM to worker PID ${pid}`);
    } catch (err) {
      logger.warn(`  Failed to kill PID ${pid}: ${String(err)}`);
    }
  }

  // Wait briefly for cleanup
  await new Promise((resolve) => setTimeout(resolve, 500));

  // Clean up
  try { unlinkSync(POOL_FILE); } catch {}
  cleanupPidFiles(state.pids.length);

  logger.info("Worker pool stopped successfully.");
}

/**
 * Read the pool state from disk.
 */
export function readPoolState(): PoolState | null {
  try {
    const raw = readFileSync(POOL_FILE, "utf-8");
    return JSON.parse(raw) as PoolState;
  } catch {
    return null;
  }
}

/**
 * Get the current pool status with health info.
 */
export function getPoolStatus(): {
  running: boolean;
  workers: { index: number; pid: number; alive: boolean }[];
  count: number;
  started_at: string | null;
} {
  const state = readPoolState();

  if (!state || state.pids.length === 0) {
    return { running: false, workers: [], count: 0, started_at: null };
  }

  const workers = state.pids.map((pid, index) => {
    let alive = false;
    try {
      process.kill(pid, 0);
      alive = true;
    } catch {
      alive = false;
    }
    return { index, pid, alive };
  });

  const anyAlive = workers.some((w) => w.alive);

  return {
    running: anyAlive,
    workers,
    count: state.count,
    started_at: state.started_at,
  };
}

// ─── Helpers ───────────────────────────────────────────────────────────

/**
 * Fallback: try to stop workers by reading individual worker.*.pid files.
 */
async function stopIndividualWorkers(): Promise<boolean> {
  let found = false;
  for (let i = 0; i < 64; i++) {
    const pidFile = join(LOOP_DIR, `worker.${i}.pid`);
    if (!existsSync(pidFile)) continue;
    found = true;

    try {
      const pidStr = readFileSync(pidFile, "utf-8").trim();
      const pid = parseInt(pidStr, 10);
      if (!isNaN(pid)) {
        process.kill(pid, "SIGTERM");
        logger.info(`  Sent SIGTERM to worker PID ${pid} (from worker.${i}.pid)`);
      }
    } catch (err) {
      // Process may already be dead
    }
    try { unlinkSync(pidFile); } catch {}
  }
  return found;
}

/**
 * Clean up all worker.*.pid files for a given count.
 */
function cleanupPidFiles(count: number): void {
  for (let i = 0; i < count; i++) {
    const pidFile = join(LOOP_DIR, `worker.${i}.pid`);
    try { unlinkSync(pidFile); } catch {}
  }
}
