import { outro } from "@clack/prompts";
import pc from "picocolors";
import { logger } from "../utils/logger.js";
import { strategize } from "../pipeline/strategist.js";
import { loadSkills } from "../pipeline/skill-loader.js";
import { weave } from "../pipeline/weaver.js";
import { critique } from "../pipeline/critic.js";

export interface RunOptions {
  task: string;
  skills?: string[];
  timeout?: number;
}

export async function runCommand(opts: RunOptions): Promise<void> {
  const { task, skills: explicitSkills } = opts;

  logger.info(`Task: "${task}"`);

  // Phase 1: Strategist — plan and detect skills
  logger.info("Strategist: analyzing task and project...", "strategist");
  const strategy = strategize(task, explicitSkills);

  switch (strategy.source) {
    case "explicit":
      logger.info(`Using explicit skills: ${strategy.skills.join(", ")}`, "strategist");
      break;
    case "auto-detect":
      logger.info(`Auto-detected skills from project + keywords: ${strategy.skills.join(", ")}`, "strategist");
      break;
    case "none":
      logger.info("No skills auto-detected. Running without skill context.", "strategist");
      break;
  }

  // Phase 2: Skill Loader — find and load skill files
  const loadedSkills = loadSkills(strategy.skills);
  if (loadedSkills.length > 0) {
    logger.info(`Loaded ${loadedSkills.length} skill(s): ${loadedSkills.map(s => s.name).join(", ")}`, "skill-loader");
  } else if (strategy.skills.length > 0) {
    logger.warn("Requested skills not found on disk. Running without them.", "skill-loader");
  }

  // Phase 3: Weaver — execute via opencode
  logger.info("Weaver: spawning agent...", "weaver");
  const weaverResult = await weave(strategy, loadedSkills);

  // Phase 4: Critic — review output
  logger.info("Critic: reviewing output...", "critic");
  const criticResult = critique(weaverResult);

  // Results
  if (criticResult.passed) {
    outro(
      pc.green("✓ Task completed") +
      `\n${pc.dim(`Duration: ${(weaverResult.durationMs / 1000).toFixed(1)}s`)}`
    );
  } else {
    outro(
      pc.red("✖ Task failed") +
      `\n${pc.dim(criticResult.feedback)}`
    );
    process.exit(1);
  }
}
