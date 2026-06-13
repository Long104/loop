import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { getLoopDir } from "../utils/config.js";
import { execa } from "execa";

export async function cancelCommand(taskId: string): Promise<void> {
  const task = dbService.getTask(taskId);
  if (!task) {
    logger.error(`Task not found: ${taskId}`);
    process.exit(1);
  }

  if (task.status === "done" || task.status === "failed") {
    logger.warn(`Task ${taskId} is already ${task.status}. Cannot cancel.`);
    process.exit(1);
  }

  // If task is running, try to kill the worker process
  if (task.status === "running") {
    const pidFile = join(getLoopDir(), "worker.pid");
    if (existsSync(pidFile)) {
      try {
        const pid = parseInt(readFileSync(pidFile, "utf-8").trim(), 10);
        // Kill just the worker process
        await execa("kill", [String(pid)], { reject: false });
        logger.info(`Sent kill signal to worker PID ${pid}`, "cancel");
      } catch {
        logger.warn("Could not kill worker process. It may have already exited.", "cancel");
      }
    }
  }

  // Mark as cancelled in DB
  const ok = dbService.cancelTask(taskId);
  if (ok) {
    logger.info(`Cancelled task: ${pc.cyan(taskId)}`);
    console.log(`Task "${task.task}" has been cancelled.`);
  } else {
    logger.error(`Failed to cancel task: ${taskId}`);
    process.exit(1);
  }
}
