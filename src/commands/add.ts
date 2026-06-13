import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";
import { basename } from "node:path";

export interface AddOptions {
  task: string;
  priority?: number;
}

export async function addCommand(opts: AddOptions): Promise<void> {
  const { task, priority = 0 } = opts;

  if (!task || task.trim().length === 0) {
    logger.error("Task cannot be empty. Provide a description like: loop add \"refactor auth middleware\"");
    process.exit(1);
  }

  const taskId = "task_" + Math.random().toString(36).substring(2, 11);
  const project = basename(process.cwd());
  const directory = process.cwd();

  dbService.addTask({
    id: taskId,
    project,
    directory,
    task,
    priority,
  });

  logger.info(`Added task to queue: ${pc.cyan(taskId)} (Priority: ${priority})`);
  console.log(`Task details: "${task}"`);
  console.log(`Run ${pc.bold("loop start")} to process the queue.`);
}
