import { outro } from "@clack/prompts";
import pc from "picocolors";
import { basename } from "node:path";
import { logger } from "../utils/logger.js";
import { executePipeline } from "../pipeline/executor.js";
import { dbService } from "../db/index.js";
import { readConfig } from "../utils/config.js";

export interface RunOptions {
  task: string;
  skills?: string[];
  timeout?: number;
}

export async function runCommand(opts: RunOptions): Promise<void> {
  const { task, skills: explicitSkills } = opts;

  if (!task || task.trim().length === 0) {
    logger.error("Task cannot be empty. Provide a description like: loop run \"add user login\"");
    process.exit(1);
  }

  const config = readConfig();
  const taskId = "run_" + Math.random().toString(36).substring(2, 11);
  const project = basename(process.cwd());

  // Reset any stale "running" tasks from previous crashed runs
  dbService.resetStaleTasks();

  dbService.addTask({
    id: taskId,
    project,
    directory: process.cwd(),
    task,
    priority: 0,
  });
  dbService.updateTaskStatus(taskId, "running");

  logger.info(`Task: "${task}"`);

  const result = await executePipeline(task, explicitSkills, process.cwd());

  // Results
  if (result.success) {
    dbService.updateTaskStatus(taskId, "done", {
      exitCode: result.exitCode,
      output: result.output,
    });
    dbService.addResult({
      id: "res_" + Math.random().toString(36).substring(2, 11),
      task_id: taskId,
      agent: result.agentUsed,
      skills_used: JSON.stringify(result.skillsUsed),
      exit_code: result.exitCode ?? null,
      output_summary: result.feedback,
      files_changed: null,
    });

    outro(
      pc.green("✓ Task completed") +
      `\n${pc.dim(`Duration: ${(result.durationMs / 1000).toFixed(1)}s`)}`
    );
  } else {
    dbService.updateTaskStatus(taskId, "failed", {
      exitCode: result.exitCode,
      output: result.output,
    });

    outro(
      pc.red("✖ Task failed") +
      `\n${pc.dim(result.feedback)}`
    );
    process.exit(1);
  }
}
