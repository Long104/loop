import { execa } from "execa";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../utils/logger.js";
import type { WeaverResult } from "./weaver.js";

export interface CriticResult {
  passed: boolean;
  feedback: string;
}

const ERROR_PATTERNS = [
  /error ts\d+/i,
  /syntaxerror/i,
  /referenceerror/i,
  /typeerror/i,
  /command failed/i,
  /compilation failed/i,
  /zsh: command not found/i,
  /bash: command not found/i,
];

/**
 * Review the output from the Weaver (opencode) and check the project state.
 */
export async function critique(
  weaverResult: WeaverResult,
  cwd?: string
): Promise<CriticResult> {
  const { success, output, exitCode, durationMs } = weaverResult;

  logger.info(`Agent completed in ${(durationMs / 1000).toFixed(1)}s (exit: ${exitCode})`, "critic");

  // Check 1: Exit code
  if (!success) {
    return {
      passed: false,
      feedback: `Agent process failed with exit code ${exitCode}. Output summary: ${(output || "").slice(-500)}`,
    };
  }

  // Check 2: Meaningful output
  if (!output || output.trim().length < 10) {
    return {
      passed: false,
      feedback: "Agent produced no meaningful output.",
    };
  }

  // Check 3: Regex error scan in output
  for (const pattern of ERROR_PATTERNS) {
    const match = output.match(pattern);
    if (match) {
      return {
        passed: false,
        feedback: `Error pattern detected in agent output: "${match[0]}"`,
      };
    }
  }

  // Check 4: Git changes check
  let filesChangedCount = 0;
  try {
    const gitStatus = await execa("git", ["status", "--porcelain"], { reject: false, cwd: cwd || process.cwd() });
    if (gitStatus.exitCode === 0 && gitStatus.stdout) {
      const lines = gitStatus.stdout.trim().split("\n").filter(Boolean);
      filesChangedCount = lines.length;
      logger.info(`Detected ${filesChangedCount} file change(s) in project.`, "critic");
    }
  } catch (err) {
    logger.debug(`Git status check skipped: ${String(err)}`, "critic");
  }

  // Check 5: Project Compilation (tsc --noEmit)
  const targetDir = cwd || process.cwd();
  const tsconfigPath = join(targetDir, "tsconfig.json");
  if (existsSync(tsconfigPath)) {
    logger.info("Running project typecheck (tsc)...", "critic");
    try {
      const typecheck = await execa("npx", ["tsc", "--noEmit"], { reject: false, cwd: targetDir });
      if (typecheck.exitCode !== 0) {
        return {
          passed: false,
          feedback: `Project compilation failed after agent changes:\n${typecheck.stdout || typecheck.stderr}`,
        };
      }
      logger.info("Project compiled successfully.", "critic");
    } catch (err) {
      logger.warn(`Failed to execute typecheck compilation: ${String(err)}`, "critic");
    }
  }

  return {
    passed: true,
    feedback: `Task completed successfully. Changed files: ${filesChangedCount}.`,
  };
}
