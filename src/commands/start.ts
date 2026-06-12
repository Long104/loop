import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getLoopDir } from "../utils/config.js";
import { logger } from "../utils/logger.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export async function startCommand(): Promise<void> {
  const loopDir = getLoopDir();
  const pidFile = join(loopDir, "worker.pid");

  // Check if already running
  if (existsSync(pidFile)) {
    const pidStr = readFileSync(pidFile, "utf-8").trim();
    const pid = parseInt(pidStr, 10);
    if (!isNaN(pid)) {
      try {
        process.kill(pid, 0); // Check if process exists
        logger.warn(`Worker daemon is already running (PID: ${pid})`);
        return;
      } catch {
        // Process doesn't exist, stale pid file
      }
    }
  }

  logger.info("Starting worker daemon in background...");

  const tsxWorkerPath = join(__dirname, "../queue/worker.ts");

  const child = spawn("npx", ["tsx", tsxWorkerPath], {
    detached: true,
    stdio: "ignore",
  });

  child.unref();

  logger.info(`Worker daemon process spawned. (PID: ${child.pid})`);
}
