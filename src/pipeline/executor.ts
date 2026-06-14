import { readConfig } from "../utils/config.js";
import { logger } from "../utils/logger.js";
import { strategize } from "./strategist.js";
import { loadSkills } from "./skill-loader.js";
import { weave } from "./weaver.js";
import { critique } from "./critic.js";
import { resolve, dirname, basename, join } from "node:path";
import { execa } from "execa";

export interface PipelineResult {
  success: boolean;
  exitCode: number | null;
  output: string;
  feedback: string;
  durationMs: number;
  skillsUsed: string[];
  agentUsed: string;
}

async function isGitRepo(dir: string): Promise<boolean> {
  try {
    const res = await execa("git", ["rev-parse", "--is-inside-work-tree"], { cwd: dir, reject: false });
    return res.exitCode === 0 && res.stdout.trim() === "true";
  } catch {
    return false;
  }
}

/**
 * Run a single attempt (Weaver + Critic) with the given agent.
 * Returns null if the attempt succeeded, or a feedback string if it failed.
 */
async function runAttempt(
  task: string,
  strategy: import("./strategist.js").StrategistResult,
  loadedSkills: import("./skill-loader.js").LoadedSkill[],
  agentName: string,
  activeCwd: string,
  attempt: number
): Promise<{
  success: boolean;
  feedback: string;
  weaverResult: import("./weaver.js").WeaverResult;
}> {
  logger.info(`Weaver: spawning agent "${agentName}" (Attempt ${attempt + 1})...`, "weaver");
  const weaverResult = await weave(strategy, loadedSkills, activeCwd, agentName);

  logger.info("Critic: reviewing output...", "critic");
  const criticResult = await critique(weaverResult, activeCwd);

  if (criticResult.passed) {
    return { success: true, feedback: criticResult.feedback, weaverResult };
  }

  return { success: false, feedback: criticResult.feedback, weaverResult };
}

/**
 * Executes the full agent pipeline (Strategist -> Skill Loader -> Weaver -> Critic)
 * with an automatic auto-fix retry loop on Critic failures, and fallback agent support.
 *
 * When `useWorktree` is true and the target directory is a git repo, the agent
 * operates in an isolated Git worktree. On success the worktree is merged back;
 * on failure it's discarded. This prevents agent modifications from landing
 * directly in your working tree.
 */
export async function executePipeline(
  task: string,
  explicitSkills?: string[],
  cwd?: string,
  useWorktree?: boolean
): Promise<PipelineResult> {
  const startTime = Date.now();
  const config = readConfig();
  const maxRetries = config.max_retries ?? 2;

  const targetDir = resolve(cwd || process.cwd());
  const useGit = useWorktree && await isGitRepo(targetDir);

  let activeCwd = targetDir;
  let tempBranch = "";
  let tempDir = "";

  // Create isolated Git worktree if requested
  if (useGit) {
    tempBranch = `loop-task-${Math.random().toString(36).substring(2, 9)}`;
    tempDir = join(dirname(targetDir), `${basename(targetDir)}-worktree-${tempBranch}`);

    logger.info(`Creating Git worktree at ${tempDir}...`, "executor");
    try {
      await execa("git", ["worktree", "add", tempDir, "-b", tempBranch], { cwd: targetDir });
      activeCwd = tempDir;
    } catch (err) {
      logger.error(`Failed to create Git worktree: ${String(err)}. Falling back to direct edits.`, "executor");
      tempBranch = "";
      tempDir = "";
    }
  }

  let pipelineResult: PipelineResult;

  try {
    // Phase 1: Strategist — plan and detect skills
    logger.info("Strategist: analyzing task and project...", "strategist");
    const strategy = await strategize(task, explicitSkills, activeCwd);

    switch (strategy.source) {
      case "explicit":
        logger.info(`Using explicit skills: ${strategy.skills.join(", ")}`, "strategist");
        break;
      case "heuristic":
        logger.info(`Heuristic detected skills: ${strategy.skills.join(", ")}`, "strategist");
        break;
      case "ai":
        logger.info(`AI Strategist selected: ${strategy.skills.join(", ")}`, "strategist");
        break;
      case "hybrid":
        logger.info(`Hybrid strategy selected: ${strategy.skills.join(", ")}`, "strategist");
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

    // Determine agent chain: primary → fallback
    const primaryAgent = config.agent?.default || "opencode";
    const fallbackAgent = config.fallback_agent;
    const agentChain = [primaryAgent];
    if (fallbackAgent && fallbackAgent !== primaryAgent) {
      agentChain.push(fallbackAgent);
    }

    let accumulatedOutput = "";
    let finalSuccess = false;
    let finalExitCode: number | null = null;
    let finalFeedback = "";
    let finalAgent = primaryAgent;

    for (const agentName of agentChain) {
      if (agentName !== primaryAgent) {
        logger.warn(`Primary agent "${primaryAgent}" exhausted retries. Falling back to "${agentName}"...`, "critic");
      }

      const agentStrategy = {
        ...strategy,
        task: accumulatedOutput.length > 0
          ? `${task}\n\n[Previous attempts with "${primaryAgent}" failed]\n${finalFeedback}`
          : task,
      };

      let attempt = 0;
      let agentSucceeded = false;

      while (attempt <= maxRetries && !agentSucceeded) {
        if (attempt > 0) {
          logger.warn(`Auto-fix loop: Attempt ${attempt + 1}/${maxRetries + 1} for agent "${agentName}" starting...`, "critic");
          agentStrategy.task = `${task}\n\n[Auto-Fix Attempt ${attempt} Feedback]\nYour previous attempt failed with the following check: "${finalFeedback}".\nPlease inspect the errors, modify files as necessary to fix it, and verify compilation.`;
        }

        const result = await runAttempt(
          agentStrategy.task,
          agentStrategy,
          loadedSkills,
          agentName,
          activeCwd,
          attempt
        );

        accumulatedOutput += `\n--- ATTEMPT ${attempt + 1} (agent: ${agentName}) OUTPUT ---\n` + result.weaverResult.output;
        finalFeedback = result.feedback;

        if (result.success) {
          agentSucceeded = true;
          finalSuccess = true;
          finalExitCode = result.weaverResult.exitCode;
          finalAgent = agentName;
          break;
        }

        attempt++;
      }

      if (agentSucceeded) break;
    }

    pipelineResult = {
      success: finalSuccess,
      exitCode: finalExitCode,
      output: accumulatedOutput,
      feedback: finalFeedback,
      durationMs: Date.now() - startTime,
      skillsUsed: strategy.skills,
      agentUsed: finalAgent,
    };

  } catch (err) {
    pipelineResult = {
      success: false,
      exitCode: null,
      output: String(err),
      feedback: `Fatal execution pipeline crash: ${String(err)}`,
      durationMs: Date.now() - startTime,
      skillsUsed: [],
      agentUsed: config.agent?.default || "opencode",
    };
  }

  // Handle worktree merge and cleanup
  if (tempDir && tempBranch) {
    try {
      if (pipelineResult.success) {
        logger.info(`Committing changes in worktree branch ${tempBranch}...`, "executor");
        await execa("git", ["add", "-A"], { cwd: tempDir });
        await execa("git", ["commit", "-m", `loop: completed task - ${task.slice(0, 50)}`], { cwd: tempDir, reject: false });

        logger.info(`Merging worktree branch ${tempBranch} back into main repository...`, "executor");
        await execa("git", ["merge", tempBranch], { cwd: targetDir });
      } else {
        logger.warn(`Task failed. Discarding changes in worktree...`, "executor");
      }
    } catch (mergeErr) {
      logger.error(`Merge failed: ${String(mergeErr)}`, "executor");
    } finally {
      logger.info(`Cleaning up Git worktree at ${tempDir}...`, "executor");
      await execa("git", ["worktree", "remove", "--force", tempDir], { cwd: targetDir, reject: false });
      await execa("git", ["branch", "-D", tempBranch], { cwd: targetDir, reject: false });
    }
  }

  return pipelineResult;
}
