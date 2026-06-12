import { logger } from "../utils/logger.js";
import type { WeaverResult } from "./weaver.js";

export interface CriticResult {
  passed: boolean;
  feedback: string;
}

/**
 * Review the output from the Weaver (opencode).
 *
 * MVP: Simple pass-through — checks exit code and output length.
 * Phase 3: Will loop-back to Weaver on failure for auto-fix.
 */
export function critique(weaverResult: WeaverResult): CriticResult {
  const { success, output, exitCode, durationMs } = weaverResult;

  logger.info(`Agent completed in ${(durationMs / 1000).toFixed(1)}s (exit: ${exitCode})`, "critic");

  // Basic checks
  if (!success) {
    return {
      passed: false,
      feedback: `Agent failed with exit code ${exitCode}. Output: ${output.slice(0, 500)}`,
    };
  }

  if (!output || output.trim().length < 10) {
    return {
      passed: false,
      feedback: "Agent produced no meaningful output.",
    };
  }

  return {
    passed: true,
    feedback: "Task completed successfully.",
  };
}
