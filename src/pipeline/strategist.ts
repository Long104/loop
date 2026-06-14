import { execa } from "execa";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../utils/logger.js";
import { buildSkillRegistry, registryForPrompt, validateSkillNames } from "./skill-registry.js";
import { readConfig } from "../utils/config.js";

// ─── Types ───────────────────────────────────────────────────────────────

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface StrategistResult {
  task: string;
  skills: string[];
  plan: string | null;
  source: "explicit" | "heuristic" | "ai" | "hybrid" | "none";
}

// ─── Static dep→skill mappings (kept for common frameworks) ──────────────
// These are always checked first — fast, free, deterministic.
// The registry-based matching handles everything else.

const DEP_TO_SKILL: Record<string, string[]> = {
  hono: ["hono"],
  "better-auth": ["better-auth", "hono"],
  next: ["next", "react"],
  react: ["react"],
  vue: ["vue"],
  prismajs: ["prisma"],
  prisma: ["prisma"],
  docker: ["docker"],
  vitest: ["vitest"],
  playwright: ["playwright"],
};

// ─── Public API ──────────────────────────────────────────────────────────

export async function strategize(
  task: string,
  explicitSkills: string[] | undefined,
  cwd?: string
): Promise<StrategistResult> {
  // Mode 1: Explicit — user passed --skill
  if (explicitSkills && explicitSkills.length > 0) {
    return {
      task,
      skills: explicitSkills,
      plan: null,
      source: "explicit",
    };
  }

  const config = readConfig();
  const mode = config.strategist_mode || "hybrid";

  // Build registry once (cached)
  const registry = buildSkillRegistry();
  logger.info(`Registry has ${registry.length} skills available`, "strategist");

  // Mode: AI-only — skip heuristic entirely
  if (mode === "ai") {
    return await askStrategist(task, cwd);
  }

  // Mode: Heuristic-only — no AI call
  if (mode === "heuristic") {
    const heuristicResult = runHeuristic(task, cwd, registry);
    return heuristicResult;
  }

  // Mode: Hybrid (default) — heuristic first, AI fallback
  const heuristicResult = runHeuristic(task, cwd, registry);

  if (heuristicResult.skills.length > 0) {
    // Heuristic found skills — but also ask AI if we're low-confidence
    // (fewer than 2 skills and task seems complex)
    const taskWords = task.split(/\s+/).length;
    if (heuristicResult.skills.length < 2 && taskWords > 8) {
      logger.info("Low heuristic confidence. Augmenting with AI strategist...", "strategist");
      const aiResult = await askStrategist(task, cwd);
      if (aiResult.source === "ai") {
        // Merge AI results with heuristic, dedup
        const merged = [...new Set([...heuristicResult.skills, ...aiResult.skills])];
        return {
          task,
          skills: merged,
          plan: `Hybrid: heuristic found ${heuristicResult.skills.join(", ")}. AI added ${aiResult.skills.join(", ")}.`,
          source: "hybrid",
        };
      }
    }

    return heuristicResult;
  }

  // Heuristic found nothing — ask AI
  logger.info("Heuristic found no skills. Querying AI Strategist...", "strategist");
  const aiResult = await askStrategist(task, cwd);
  if (aiResult.source === "ai") {
    return aiResult;
  }

  // AI also failed — return none
  return {
    task,
    skills: [],
    plan: null,
    source: "none",
  };
}

// ─── Heuristic matching ──────────────────────────────────────────────────

function runHeuristic(
  task: string,
  cwd: string | undefined,
  registry: ReturnType<typeof buildSkillRegistry>
): StrategistResult {
  // 1. package.json dep detection (fast, deterministic)
  const depSkills = autoDetectFromDeps(cwd);

  // 2. Registry trigger matching (replaces hardcoded KEYWORD_TO_SKILL)
  const triggerSkills = matchRegistryTriggers(task, registry);

  const skills = [...new Set([...depSkills, ...triggerSkills])];

  if (skills.length > 0) {
    const parts: string[] = [];
    if (depSkills.length > 0) parts.push(`deps: ${depSkills.join(", ")}`);
    if (triggerSkills.length > 0) parts.push(`triggers: ${triggerSkills.join(", ")}`);
    return {
      task,
      skills,
      plan: `Auto-detected (${parts.join(" | ")})`,
      source: "heuristic",
    };
  }

  return {
    task,
    skills: [],
    plan: null,
    source: "none",
  };
}

function autoDetectFromDeps(cwd?: string): string[] {
  try {
    const pkgPath = join(cwd || process.cwd(), "package.json");
    if (!existsSync(pkgPath)) return [];

    const pkg = JSON.parse(readFileSync(pkgPath, { encoding: "utf-8" })) as PackageJson;
    const allDeps = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
    };

    const detected: string[] = [];
    for (const [dep, skills] of Object.entries(DEP_TO_SKILL)) {
      if (dep in allDeps) {
        detected.push(...skills);
      }
    }

    return [...new Set(detected)];
  } catch {
    return [];
  }
}

/**
 * Match task text against skill registry triggers + descriptions.
 * Two strategies:
 *   1. Trigger match — skill's trigger appears as substring in task
 *   2. Name match — skill's directory name (cleaned) appears in task
 */
function matchRegistryTriggers(
  task: string,
  registry: ReturnType<typeof buildSkillRegistry>
): string[] {
  const searchText = task.toLowerCase().replace(/[-_]/g, " ");
  const matched: string[] = [];

  for (const skill of registry) {
    let hit = false;

    // Strategy 1: trigger list
    for (const trigger of skill.triggers) {
      const cleanTrigger = trigger.toLowerCase().replace(/[-_]/g, " ").trim();
      if (cleanTrigger.length >= 3 && searchText.includes(cleanTrigger)) {
        hit = true;
        break;
      }
    }

    // Strategy 2: skill name
    if (!hit) {
      const cleanName = skill.name.toLowerCase().replace(/[-_]/g, " ").trim();
      if (cleanName.length >= 4 && searchText.includes(cleanName)) {
        hit = true;
      }
    }

    if (hit) {
      matched.push(skill.name);
    }
  }

  return [...new Set(matched)];
}

// ─── AI Strategist ────────────────────────────────────────────────────────

async function askStrategist(
  task: string,
  cwd?: string
): Promise<StrategistResult> {
  const registry = buildSkillRegistry();

  if (registry.length === 0) {
    logger.warn("No skills in registry. AI strategist has nothing to match.", "strategist");
    return { task, skills: [], plan: null, source: "none" };
  }

  const skillList = registryForPrompt();
  const fileList = buildFileContext(cwd);

  const prompt = `You are a Loop Strategist AI. Your job is to select which skills are needed for a task.

TASK: "${task}"

AVAILABLE SKILLS:
${skillList}

PROJECT CONTEXT:
${fileList}

RULES:
1. Select ONLY skills from the list above. Do NOT invent skill names.
2. Return a JSON object with this exact format:
{"skills": ["skill-name1", "skill-name2"], "reasoning": "brief explanation"}
3. If no skills are needed, return: {"skills": [], "reasoning": "none needed"}
4. Output ONLY the JSON. No markdown, no chat, no formatting.`;

  try {
    logger.info("Querying AI Strategist (opencode)...", "strategist");

    const aiCall = await execa("opencode", ["run", "--dangerously-skip-permissions", prompt], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 45 * 1000,
      reject: false,
    });

    if (aiCall.exitCode !== 0 || !aiCall.stdout) {
      logger.warn(`AI Strategist call failed (exit ${aiCall.exitCode})`, "strategist");
      return { task, skills: [], plan: null, source: "none" };
    }

    // Extract JSON from output (may have surrounding text)
    const jsonMatch = aiCall.stdout.match(/\{[\s\S]*?"skills"[\s\S]*?\}/);
    if (!jsonMatch) {
      logger.warn("AI Strategist returned no parseable JSON", "strategist");
      logger.debug(`AI output: ${aiCall.stdout.slice(0, 300)}`, "strategist");
      return { task, skills: [], plan: null, source: "none" };
    }

    let parsed: { skills?: string[]; reasoning?: string };
    try {
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      logger.warn("AI Strategist JSON parse failed", "strategist");
      return { task, skills: [], plan: null, source: "none" };
    }

    const rawSkills = Array.isArray(parsed.skills) ? parsed.skills : [];
    const cleanSkills = rawSkills.map((s) => String(s).trim().toLowerCase());

    // Validate against registry — reject hallucinated names
    const validSkills = validateSkillNames(cleanSkills);

    const rejected = cleanSkills.filter((s) => !validSkills.includes(s));
    if (rejected.length > 0) {
      logger.warn(`AI Strategist returned unknown skills (ignored): ${rejected.join(", ")}`, "strategist");
    }

    if (validSkills.length > 0) {
      logger.info(`AI Strategist selected: ${validSkills.join(", ")}`, "strategist");
      return {
        task,
        skills: validSkills,
        plan: parsed.reasoning ? `AI: ${parsed.reasoning}` : `AI selected: ${validSkills.join(", ")}`,
        source: "ai",
      };
    }

    logger.info("AI Strategist found no matching skills", "strategist");
    return { task, skills: [], plan: null, source: "none" };
  } catch (err) {
    logger.warn(`AI Strategist error: ${String(err)}`, "strategist");
    return { task, skills: [], plan: null, source: "none" };
  }
}

/**
 * Build a compact summary of the project's key files for the AI prompt.
 */
function buildFileContext(cwd?: string): string {
  const dir = cwd || process.cwd();
  const lines: string[] = [];

  // package.json
  try {
    const pkgPath = join(dir, "package.json");
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
      const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) });
      if (deps.length > 0) {
        lines.push(`Dependencies: ${deps.slice(0, 30).join(", ")}`);
      }
      if (pkg.name) lines.push(`Project: ${pkg.name}`);
    }
  } catch {}

  // Check for common config files
  const markers = [
    "tsconfig.json",
    "Dockerfile",
    "docker-compose.yml",
    ".opencode/skills",
    "go.mod",
    "Cargo.toml",
    "requirements.txt",
    "Gemfile",
  ];

  for (const marker of markers) {
    if (existsSync(join(dir, marker))) {
      lines.push(`Has: ${marker}`);
    }
  }

  return lines.length > 0 ? lines.join("\n") : "(no project context detected)";
}
