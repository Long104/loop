import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";

export async function historyCommand(): Promise<void> {
  const history = dbService.getHistory();
  if (history.length === 0) {
    logger.info("No task history found.");
    return;
  }
  
  console.log(pc.bold("\nTask Run History:\n"));
  console.log(pc.gray("ID               │ Project      │ Status   │ Created At          │ Task"));
  console.log(pc.gray("─────────────────┼──────────────┼──────────┼─────────────────────┼──────────────────────────────"));
  
  for (const row of history) {
    const id = row.id.padEnd(16).slice(0, 16);
    const project = row.project.padEnd(12).slice(0, 12);
    
    let statusColor = pc.gray;
    if (row.status === "done") statusColor = pc.green;
    else if (row.status === "failed") statusColor = pc.red;
    else if (row.status === "running") statusColor = pc.yellow;
    const status = statusColor(row.status.padEnd(8));
    
    // Convert UTC SQLite string to local date string cleanly
    let createdAt = "—".padEnd(19);
    if (row.created_at) {
      // SQLite datetime('now') returns UTC time, add Z so JS Date parses it as UTC
      const dateStr = row.created_at.includes("Z") ? row.created_at : row.created_at + "Z";
      createdAt = new Date(dateStr).toLocaleString().padEnd(19);
    }
    const task = row.task;
    
    console.log(`${pc.cyan(id)} │ ${project} │ ${status} │ ${createdAt} │ ${task}`);
  }
  console.log("");
}
