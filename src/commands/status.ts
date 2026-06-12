import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pc from "picocolors";
import { getLoopDir } from "../utils/config.js";
import { dbService } from "../db/index.js";

export async function statusCommand(): Promise<void> {
  const loopDir = getLoopDir();
  const pidFile = join(loopDir, "worker.pid");

  let workerStatus = pc.red("OFFLINE");
  let pidInfo = "";

  if (existsSync(pidFile)) {
    const pidStr = readFileSync(pidFile, "utf-8").trim();
    const pid = parseInt(pidStr, 10);
    if (!isNaN(pid)) {
      try {
        process.kill(pid, 0); // Check if process exists
        workerStatus = pc.green("RUNNING");
        pidInfo = pc.gray(`(PID: ${pid})`);
      } catch {
        workerStatus = pc.yellow("STALE (Dead PID)");
      }
    }
  }

  console.log(pc.bold("\nLoop Orchestrator Status:"));
  console.log(`Worker Pool:   ${workerStatus} ${pidInfo}\n`);

  // Print Queue status
  const pending = dbService.getPendingTasks();
  const history = dbService.getHistory();
  const running = history.filter(t => t.status === "running");

  console.log(pc.bold("Active Tasks:"));
  if (running.length === 0 && pending.length === 0) {
    console.log(pc.gray("  No active or pending tasks."));
  } else {
    if (running.length > 0) {
      console.log(pc.yellow(`  Running: ${running.length} task(s)`));
      for (const t of running) {
        console.log(`    - ${pc.cyan(t.id)}: "${t.task}" (Project: ${t.project})`);
      }
    }
    if (pending.length > 0) {
      console.log(pc.cyan(`  Pending: ${pending.length} task(s)`));
      for (const t of pending) {
        console.log(`    - ${pc.cyan(t.id)}: "${t.task}" [Priority: ${t.priority}]`);
      }
    }
  }

  // Print summary counts
  const doneCount = history.filter(t => t.status === "done").length;
  const failedCount = history.filter(t => t.status === "failed").length;

  console.log(pc.bold("\nQueue Summary:"));
  console.log(`  Completed:  ${pc.green(doneCount)} task(s)`);
  console.log(`  Failed:     ${pc.red(failedCount)} task(s)`);
  console.log("");
}
