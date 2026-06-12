import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getLoopDir } from "../utils/config.js";
import { logger } from "../utils/logger.js";

export async function stopCommand(): Promise<void> {
  const loopDir = getLoopDir();
  const pidFile = join(loopDir, "worker.pid");

  if (!existsSync(pidFile)) {
    logger.warn("Worker daemon is not running (no PID file found).");
    return;
  }

  const pidStr = readFileSync(pidFile, "utf-8").trim();
  const pid = parseInt(pidStr, 10);
  if (isNaN(pid)) {
    logger.error("Invalid PID file. Cleaning up...");
    try {
      unlinkSync(pidFile);
    } catch {}
    return;
  }

  logger.info(`Stopping worker daemon (PID: ${pid})...`);
  try {
    process.kill(pid, "SIGTERM");
    
    // Wait a brief moment to let it clean up
    await new Promise((resolve) => setTimeout(resolve, 500));
    
    if (existsSync(pidFile)) {
      try {
        unlinkSync(pidFile);
      } catch {}
    }
    logger.info("Worker stopped successfully.");
  } catch (err) {
    logger.warn(`Failed to stop process ${pid}: ${String(err)}. Process might already be dead.`);
    try {
      unlinkSync(pidFile);
    } catch {}
  }
}
