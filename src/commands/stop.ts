import { stopPool } from "../queue/worker-pool.js";

export async function stopCommand(): Promise<void> {
  await stopPool();
}
