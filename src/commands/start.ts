import { startPool } from "../queue/worker-pool.js";
import { readConfig } from "../utils/config.js";
import { logger } from "../utils/logger.js";

export async function startCommand(): Promise<void> {
  const config = readConfig();
  const workerCount = config.workers ?? 3;

  logger.info(`Starting worker pool (configured workers: ${workerCount})...`);
  await startPool(workerCount);
}
