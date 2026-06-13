import { execa } from "execa";
import pc from "picocolors";
import { logger } from "../utils/logger.js";
import { readConfig } from "../utils/config.js";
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
  agentUsed: string;
}

/**
 * Resolve the backend command for a given agent name from config.
 */
function resolveAgentCommand(agentName: string): { bin: string; args: string[] } {
  const config = readConfig();
  const backend = config.agent?.backends?.[agentName];

  if (backend?.command) {
    const parts = backend.command.split(" ");
    return { bin: parts[0], args: parts.slice(1) };
  }

  // Fallback: treat agentName as the binary itself
  return { bin: agentName, args: [] };
}

/**
 * Assemble the full prompt and spawn the specified agent to execute the task.
 */
export async function weave(
  strategistResult: StrategistResult,
  skills: LoadedSkill[],
  cwd?: string,
  agentName?: string
): Promise<WeaverResult> {
  const startTime = Date.now();

  // Resolve which agent to use
  const config = readConfig();
  const effectiveAgent = agentName || config.agent?.default || "opencode";
  const { bin, args } = resolveAgentCommand(effectiveAgent);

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

  const workDir = cwd || process.cwd();
  promptParts.push("");
  promptParts.push(
    `Work in the directory: ${workDir}. Always use this path when creating or modifying files. When you are done, output a summary of what you did.`
  );

  const fullPrompt = promptParts.join("\n");

  // Build final args
  const agentArgs = [...args];
  if (bin === "opencode") {
    if (!agentArgs.includes("--dangerously-skip-permissions")) {
      agentArgs.push("--dangerously-skip-permissions");
    }
  }
  agentArgs.push(fullPrompt);

  logger.info(`Spawning agent: ${effectiveAgent} (${bin})...`, "weaver");
  logger.debug(`Prompt (first 200 chars): ${fullPrompt.slice(0, 200)}...`, "weaver");

  try {
    const child = execa(bin, agentArgs, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10 * 60 * 1000, // 10 minutes
      reject: false,
      cwd: cwd || process.cwd(),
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
      agentUsed: effectiveAgent,
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    return {
      success: false,
      output: String(error),
      exitCode: null,
      durationMs,
      agentUsed: effectiveAgent,
    };
  }
}
