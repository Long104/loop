import pc from "picocolors";
import { dbService } from "../db/index.js";
import { logger } from "../utils/logger.js";
import { basename } from "node:path";

export interface AddOptions {
  task: string;
  priority?: number;
}

/**
 * Extract meaningful keywords from a task description for duplicate matching.
 */
function extractKeywords(task: string): string[] {
  // Remove common stop words and split
  const stopWords = new Set([
    "the", "a", "an", "in", "on", "at", "to", "for", "of", "with",
    "and", "or", "but", "is", "are", "was", "were", "be", "been",
    "being", "have", "has", "had", "do", "does", "did", "will",
    "would", "could", "should", "may", "might", "shall", "can",
    "this", "that", "these", "those", "it", "its", "from", "by",
    "as", "into", "through", "during", "before", "after", "above",
    "below", "up", "down", "out", "off", "over", "under", "again",
    "further", "then", "once", "here", "there", "when", "where",
    "why", "how", "all", "each", "every", "both", "few", "more",
    "most", "other", "some", "such", "no", "nor", "not", "only",
    "own", "same", "so", "than", "too", "very", "just", "because",
    "about", "if", "then", "else", "also", "get", "make", "need",
    "add", "fix", "update", "remove", "delete", "change", "create",
  ]);

  return task
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w));
}

/**
 * Check if two tasks are similar based on keyword overlap.
 */
function areSimilar(a: string, b: string): boolean {
  const ka = extractKeywords(a);
  const kb = extractKeywords(b);
  if (ka.length === 0 || kb.length === 0) return false;

  const setB = new Set(kb);
  const intersection = ka.filter((w) => setB.has(w)).length;
  const minLen = Math.min(ka.length, kb.length);
  return intersection / minLen >= 0.5;
}

export async function addCommand(opts: AddOptions): Promise<void> {
  const { task, priority = 0 } = opts;

  if (!task || task.trim().length === 0) {
    logger.error("Task cannot be empty. Provide a description like: loop add \"refactor auth middleware\"");
    process.exit(1);
  }

  // Search for similar pending tasks
  const pending = dbService.searchPendingTasks(task);
  const duplicates = pending.filter((t) => areSimilar(t.task, task));

  if (duplicates.length > 0) {
    logger.warn("Found similar pending task(s):");
    for (const dup of duplicates) {
      console.log(`  ${pc.cyan(dup.id)} — "${dup.task}" ${pc.dim(`(P${dup.priority})`)}`);
    }
    console.log(pc.dim("Consider whether this is a duplicate before proceeding."));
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
  if (duplicates.length > 0) {
    console.log("");
    console.log(pc.dim(`Duplicate warning: ${duplicates.length} similar task(s) already pending.`));
  }
  console.log(`Run ${pc.bold("loop start")} to process the queue.`);
}
