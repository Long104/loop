import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";

export async function logsCommand(taskId: string): Promise<void> {
  const task = dbService.getTask(taskId);
  if (!task) {
    logger.error(`Task "${taskId}" not found in database.`);
    process.exit(1);
  }

  console.log(pc.bold(`\nLogs for Task ${pc.cyan(taskId)} ("${task.task}"):`));
  console.log(pc.gray(`Project:    ${task.project}`));
  console.log(pc.gray(`Status:     ${task.status}`));
  console.log(pc.gray(`Exit Code:  ${task.exit_code ?? "—"}`));
  console.log(pc.gray("══════════════════════════════════════════════════════════════"));
  
  if (!task.output || task.output.trim().length === 0) {
    console.log(pc.gray("  No execution logs recorded."));
  } else {
    console.log(task.output);
  }
  console.log(pc.gray("══════════════════════════════════════════════════════════════\n"));
}
