import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { logger } from "../utils/logger.js";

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

export function strategize(
  task: string,
  explicitSkills: string[] | undefined
): StrategistResult {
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
  const detected = autoDetectSkills();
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

  return {
    task,
    skills: [],
    plan: null,
    source: "none",
  };
}

function autoDetectSkills(): string[] {
  try {
    const pkgPath = join(process.cwd(), "package.json");
    if (!existsSync(pkgPath)) return [];

    const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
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
