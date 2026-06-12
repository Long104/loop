import { execa } from "execa";
import pc from "picocolors";
import { logger } from "../utils/logger.js";
import type { LoadedSkill } from "./skill-loader.js";
import type { StrategistResult } from "./strategist.js";

class LinePrefixStreamer {
  private buffer = "";
  private prefix: string;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  write(chunk: string) {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";

    for (const line of lines) {
      console.log(`${this.prefix} ${line}`);
    }
  }

  flush() {
    if (this.buffer.trim().length > 0) {
      console.log(`${this.prefix} ${this.buffer}`);
      this.buffer = "";
    }
  }
}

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

  logger.info("Spawning opencode...", "weaver");
  logger.debug(`Prompt (first 200 chars): ${fullPrompt.slice(0, 200)}...`, "weaver");

  try {
    const child = execa("opencode", ["run", "--dangerously-skip-permissions", fullPrompt], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10 * 60 * 1000, // 10 minutes
      reject: false,
    });

    const prefix = pc.gray("[weaver]");
    const streamer = new LinePrefixStreamer(prefix);

    // Stream output to console as it arrives
    let output = "";
    if (child.stdout) {
      child.stdout.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        streamer.write(text);
      });
    }
    if (child.stderr) {
      child.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        streamer.write(text);
      });
    }

    const result = await child;
    streamer.flush();
    const durationMs = Date.now() - startTime;

    return {
      success: result.exitCode === 0,
      output,
      exitCode: result.exitCode ?? null,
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
