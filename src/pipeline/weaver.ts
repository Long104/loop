import { execa } from "execa";
import { logger } from "../utils/logger.js";
import type { LoadedSkill } from "./skill-loader.js";
import type { StrategistResult } from "./strategist.js";

export interface WeaverResult {
  success: boolean;
  output: string;
  exitCode: number | null;
  durationMs: number;
}

/**
 * Assemble the full prompt and spawn opencode to execute the task.
 */
export async function weave(
  strategistResult: StrategistResult,
  skills: LoadedSkill[]
): Promise<WeaverResult> {
  const startTime = Date.now();

  // Build the system prompt
  const promptParts: string[] = [
    "You are an expert coding assistant. Complete the following task:",
    "",
  ];

  // Append loaded skills as context
  if (skills.length > 0) {
    promptParts.push("--- LOADED SKILLS ---");
    for (const skill of skills) {
      promptParts.push(skill.content);
    }
    promptParts.push("--- END SKILLS ---");
    promptParts.push("");
  }

  // Append task and plan
  promptParts.push(`TASK: ${strategistResult.task}`);
  if (strategistResult.plan) {
    promptParts.push(`PLAN: ${strategistResult.plan}`);
  }

  promptParts.push("");
  promptParts.push(
    "Work in the current directory. When you are done, output a summary of what you did."
  );

  const fullPrompt = promptParts.join("\n");

  logger.info("Spawning opencode...");
  logger.debug(`Prompt (first 200 chars): ${fullPrompt.slice(0, 200)}...`);

  try {
    const child = execa("opencode", ["run", fullPrompt], {
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 10 * 60 * 1000, // 10 minutes
      reject: false,
    });

    // Stream output to console as it arrives
    let output = "";
    if (child.stdout) {
      child.stdout.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        process.stdout.write(text);
      });
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        process.stderr.write(text);
      });
    }

    const result = await child;
    const durationMs = Date.now() - startTime;

    return {
      success: result.exitCode === 0,
      output,
      exitCode: result.exitCode,
      durationMs,
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    return {
      success: false,
      output: String(error),
      exitCode: null,
      durationMs,
    };
  }
}
