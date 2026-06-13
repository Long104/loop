import pc from "picocolors";
import { dbService } from "../db/index.js";

export async function listCommand(): Promise<void> {
  const all = dbService.getHistory();

  const sections: Array<{ label: string; status: string; color: (s: string) => string }> = [
    { label: "TODO", status: "pending", color: pc.cyan },
    { label: "RUNNING", status: "running", color: pc.yellow },
    { label: "DONE", status: "done", color: pc.green },
    { label: "FAILED", status: "failed", color: pc.red },
  ];

  let hasAny = false;
  for (const section of sections) {
    const tasks = all.filter((t) => t.status === section.status);
    if (tasks.length === 0) continue;
    hasAny = true;

    console.log("");
    console.log(section.color(` ┌─ ${section.label} ──────────────────────────────`));
    for (const t of tasks) {
      const id = pc.dim(t.id);
      const task = t.task.length > 60 ? t.task.slice(0, 57) + "..." : t.task;
      const prio = `P${t.priority}`;
      const time = t.created_at
        ? new Date(t.created_at + (t.created_at.includes("Z") ? "" : "Z")).toLocaleString()
        : "";
      console.log(section.color(` │ ${id} ${task} ${pc.dim(prio)} ${pc.dim(time)}`));
    }
    console.log(section.color(` └────────────────────────────────────────────`));
  }

  if (!hasAny) {
    console.log(pc.dim("No tasks in the queue."));
  }
}
