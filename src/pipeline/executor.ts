import { readConfig } from "../utils/config.js";
import { logger } from "../utils/logger.js";
import { strategize } from "./strategist.js";
import { loadSkills } from "./skill-loader.js";
import { weave } from "./weaver.js";
import { critique } from "./critic.js";

export interface PipelineResult {
  success: boolean;
  exitCode: number | null;
  output: string;
  feedback: string;
  durationMs: number;
  skillsUsed: string[];
}

/**
 * Executes the full agent pipeline (Strategist -> Skill Loader -> Weaver -> Critic)
 * with an automatic auto-fix retry loop on Critic failures.
 */
export async function executePipeline(
  task: string,
  explicitSkills?: string[],
  cwd?: string
): Promise<PipelineResult> {
  const startTime = Date.now();
  const config = readConfig();
  const maxRetries = config.max_retries ?? 2;

  // Phase 1: Strategist — plan and detect skills
  logger.info("Strategist: analyzing task and project...", "strategist");
  const strategy = await strategize(task, explicitSkills, cwd);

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

  let attempt = 0;
  let currentTaskText = task;
  let currentStrategy = { ...strategy };
  let accumulatedOutput = "";

  while (attempt <= maxRetries) {
    if (attempt > 0) {
      logger.warn(`Auto-fix loop: Attempt ${attempt + 1}/${maxRetries + 1} starting...`, "critic");
    }

    // Phase 3: Weaver — execute agent
    logger.info(`Weaver: spawning agent (Attempt ${attempt + 1})...`, "weaver");
    const weaverResult = await weave(currentStrategy, loadedSkills, cwd);
    accumulatedOutput += `\n--- ATTEMPT ${attempt + 1} OUTPUT ---\n` + weaverResult.output;

    // Phase 4: Critic — review output
    logger.info("Critic: reviewing output...", "critic");
    const criticResult = await critique(weaverResult, cwd);

    if (criticResult.passed) {
      return {
        success: true,
        exitCode: weaverResult.exitCode,
        output: accumulatedOutput,
        feedback: criticResult.feedback,
        durationMs: Date.now() - startTime,
        skillsUsed: strategy.skills,
      };
    }

    // Auto-fix retry
    if (attempt < maxRetries) {
      logger.warn(`Critic check failed: ${criticResult.feedback}. Preparing auto-fix feedback...`, "critic");
      
      // Inject feedback for the next attempt
      currentTaskText = `${task}\n\n[Auto-Fix Attempt ${attempt + 1} Feedback]\nYour previous attempt failed with the following check: "${criticResult.feedback}".\nPlease inspect the errors, modify files as necessary to fix it, and verify compilation.`;
      
      currentStrategy = {
        ...strategy,
        task: currentTaskText,
        plan: strategy.plan ? `${strategy.plan} (Auto-fix feedback injected)` : "Auto-fix feedback injected",
      };
      
      attempt++;
    } else {
      // Out of retries
      return {
        success: false,
        exitCode: weaverResult.exitCode,
        output: accumulatedOutput,
        feedback: `All ${maxRetries + 1} attempts failed. Last feedback: ${criticResult.feedback}`,
        durationMs: Date.now() - startTime,
        skillsUsed: strategy.skills,
      };
    }
  }

  return {
    success: false,
    exitCode: null,
    output: accumulatedOutput,
    feedback: "Max retries reached without success.",
    durationMs: Date.now() - startTime,
    skillsUsed: strategy.skills,
  };
}
