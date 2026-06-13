import { execa } from "execa";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../utils/logger.js";

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

export interface StrategistResult {
  task: string;
  skills: string[];
  plan: string | null;
  source: "explicit" | "auto-detect" | "none";
}

/**
 * Known dependency → skill mappings.
 * When a project has these in package.json, the strategist
 * auto-loads the corresponding skill.
 */
const DEP_TO_SKILL: Record<string, string[]> = {
  hono: ["hono"],
  "better-auth": ["better-auth", "hono"],
  "next": ["next", "react"],
  react: ["react"],
  vue: ["vue"],
  prismajs: ["prisma"],
  prisma: ["prisma"],
  docker: ["docker"],
  vitest: ["vitest"],
  playwright: ["playwright"],
};

const KEYWORD_TO_SKILL: Record<string, string[]> = {
  auth: ["better-auth", "hono"],
  login: ["better-auth", "hono"],
  docker: ["docker"],
  deploy: ["docker"],
  test: ["vitest", "playwright"],
  prisma: ["prisma"],
  database: ["prisma"],
  hono: ["hono"],
  api: ["hono"],
};

export async function strategize(
  task: string,
  explicitSkills: string[] | undefined,
  cwd?: string
): Promise<StrategistResult> {
  // If user passed --skill, use it directly
  if (explicitSkills && explicitSkills.length > 0) {
    return {
      task,
      skills: explicitSkills,
      plan: null,
      source: "explicit",
    };
  }

  // Auto-detect from project
  const detected = autoDetectSkills(cwd);
  const keywordSkills = matchKeywords(task);

  const skills = [...new Set([...detected, ...keywordSkills])];

  if (skills.length > 0) {
    return {
      task,
      skills,
      plan: `Auto-detected: project has ${detected.join(", ")}. Task mentions ${keywordSkills.join(", ")}.`,
      source: "auto-detect",
    };
  }

  // AI Fallback
  logger.info("Heuristic strategy found no skills. Querying AI Strategist fallback...", "strategist");
  try {
    const prompt = `You are a Loop Strategist. Analyze this task: "${task}".
Look at the project environment and files. Which of the following skills are needed for this task?
Available skills: hono, better-auth, react, vue, docker, vitest, playwright, prisma.
Output ONLY a comma-separated list of matching skill names. No formatting, no chat. Example: "hono,better-auth". If none, output "none".`;

    const aiCall = await execa("opencode", ["run", "--dangerously-skip-permissions", prompt], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 45 * 1000, // 45s timeout
      reject: false,
    });

    if (aiCall.exitCode === 0 && aiCall.stdout) {
      const response = aiCall.stdout.trim().toLowerCase();
      if (response !== "none" && response.length > 1) {
        const aiSkills = response
          .split(",")
          .map((s) => s.trim())
          .filter((s) => ["hono", "better-auth", "react", "vue", "docker", "vitest", "playwright", "prisma"].includes(s));
        
        if (aiSkills.length > 0) {
          logger.info(`AI Strategist recommended: ${aiSkills.join(", ")}`, "strategist");
          return {
            task,
            skills: aiSkills,
            plan: `AI recommended: ${aiSkills.join(", ")}`,
            source: "auto-detect",
          };
        }
      }
    }
  } catch (err) {
    logger.warn(`AI Strategist query failed: ${String(err)}`, "strategist");
  }

  return {
    task,
    skills: [],
    plan: null,
    source: "none",
  };
}

function autoDetectSkills(cwd?: string): string[] {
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

function matchKeywords(task: string): string[] {
  const lower = task.toLowerCase();
  const matched: string[] = [];

  for (const [keyword, skills] of Object.entries(KEYWORD_TO_SKILL)) {
    if (lower.includes(keyword)) {
      matched.push(...skills);
    }
  }

  return [...new Set(matched)];
}
