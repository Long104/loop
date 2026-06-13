import { dbService } from "../db/index.js";
import { executePipeline } from "../pipeline/executor.js";
import { logger } from "../utils/logger.js";
import { join } from "node:path";
import { getLoopDir } from "../utils/config.js";
import { writeFileSync, unlinkSync } from "node:fs";

const LOOP_DIR = getLoopDir();
const PID_FILE = join(LOOP_DIR, "worker.pid");

async function runWorker() {
  logger.info("Loop Worker daemon started.", "worker");
  
  // Write PID file
  writeFileSync(PID_FILE, process.pid.toString(), "utf-8");

  // Graceful shutdown handlers
  const cleanup = () => {
    try {
      unlinkSync(PID_FILE);
    } catch {}
    logger.info("Loop Worker daemon stopped.", "worker");
    process.exit(0);
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  while (true) {
    try {
      const database = dbService.getDb();
      
      // Atomically pop and lock task under transaction to prevent race conditions
      const currentTask = database.transaction(() => {
        const pending = dbService.getPendingTasks();
        if (pending.length > 0) {
          const task = pending[0];
          dbService.updateTaskStatus(task.id, "running");
          return task;
        }
        return null;
      })();

      if (currentTask) {
        logger.info(`Popped task: ${currentTask.id} ("${currentTask.task}")`, "worker");
        
        const cwd = currentTask.directory && currentTask.directory.trim().length > 0 ? currentTask.directory : undefined;
        const result = await executePipeline(currentTask.task, undefined, cwd);
        
        if (result.success) {
          dbService.updateTaskStatus(currentTask.id, "done", {
            exitCode: result.exitCode,
            output: result.output,
          });
          dbService.addResult({
            id: "res_" + Math.random().toString(36).substring(2, 11),
            task_id: currentTask.id,
            agent: "opencode",
            skills_used: JSON.stringify(result.skillsUsed),
            exit_code: result.exitCode ?? null,
            output_summary: result.feedback,
            files_changed: null,
          });
          logger.info(`[${currentTask.id}] Completed successfully!`, "worker");
        } else {
          dbService.updateTaskStatus(currentTask.id, "failed", {
            exitCode: result.exitCode,
            output: result.output,
          });
          logger.error(`[${currentTask.id}] Failed: ${result.feedback}`, "worker");
        }
      }
    } catch (err) {
      logger.error(`Worker error: ${String(err)}`, "worker");
    }
    
    // Poll every 2 seconds
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}

runWorker().catch((err) => {
  logger.error(`Fatal worker crash: ${String(err)}`, "worker");
  process.exit(1);
});
