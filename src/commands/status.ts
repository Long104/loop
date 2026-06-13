import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pc from "picocolors";
import { getLoopDir } from "../utils/config.js";
import { dbService } from "../db/index.js";
import { getPoolStatus } from "../queue/worker-pool.js";

export async function statusCommand(): Promise<void> {
  const loopDir = getLoopDir();
  const poolStatus = getPoolStatus();

  console.log(pc.bold("\nLoop Orchestrator Status:"));

  // Worker Pool
  if (poolStatus.running) {
    console.log(`Worker Pool:   ${pc.green("RUNNING")} (${pc.gray(`${poolStatus.workers.filter(w => w.alive).length}/${poolStatus.count} workers alive)`)}`);
    console.log();
    console.log(pc.bold("  Workers:"));
    for (const w of poolStatus.workers) {
      const status = w.alive ? pc.green("● alive") : pc.red("○ dead");
      console.log(`    Worker #${w.index}  ${status}  ${pc.gray(`(PID: ${w.pid})`)}`);
    }
    if (poolStatus.started_at) {
      console.log(`  ${pc.gray(`Pool started: ${poolStatus.started_at}`)}`);
    }
  } else {
    console.log(`Worker Pool:   ${pc.red("OFFLINE")}`);
  }
  console.log();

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
