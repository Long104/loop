import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";

export async function deleteCommand(taskId: string): Promise<void> {
  const task = dbService.getTask(taskId);
  if (!task) {
    logger.error(`Task not found: ${taskId}`);
    process.exit(1);
  }

  const ok = dbService.deleteTask(taskId);
  if (ok) {
    logger.info(`Deleted task: ${pc.cyan(taskId)}`);
    console.log(`Task "${task.task}" has been permanently deleted.`);
  } else {
    logger.error(`Failed to delete task: ${taskId}`);
    process.exit(1);
  }
}
