import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { logger } from "../utils/logger.js";

export interface LoadedSkill {
  name: string;
  source: string;
  content: string;
}

/**
 * Build a list of directories to search for skills, in priority order.
 */
function getSkillDirs(): string[] {
  return [
    join(homedir(), ".loop", "skills"),
    join(process.cwd(), ".opencode", "skills"),
    join(homedir(), ".config", ".opencode", "skills"),
    join(homedir(), ".agents", "skills"),
  ];
}

/**
 * Find and load skill files from all 3 sources.
 * Returns found skills with their file contents.
 */
export function loadSkills(skillNames: string[]): LoadedSkill[] {
  const dirs = getSkillDirs();
  const loaded: LoadedSkill[] = [];

  for (const name of skillNames) {
    const found = findSkill(name, dirs);
    if (found) {
      loaded.push(found);
      logger.debug(`Loaded skill: ${found.name} ← ${found.source}`);
    } else {
      logger.warn(`Skill "${name}" not found in any skill directory`);
    }
  }

  return loaded;
}

function findSkill(
  name: string,
  dirs: string[]
): LoadedSkill | null {
  // Try .md and .txt extensions
  const extensions = [".md", ".txt"];

  for (const dir of dirs) {
    const expandedDir = dir.replace("~", homedir());
    for (const ext of extensions) {
      const filePath = join(expandedDir, `${name}${ext}`);
      if (existsSync(filePath)) {
        const content = readFileSync(filePath, "utf-8");
        return { name, source: filePath, content };
      }
    }
  }

  return null;
}
