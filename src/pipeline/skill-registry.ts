import { readFileSync, existsSync, readdirSync, type Dirent } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { logger } from "../utils/logger.js";

// ─── Types ───────────────────────────────────────────────────────────────

export interface SkillRegistryEntry {
  name: string;
  description: string;
  triggers: string[];
  source: string;   // file path
  dir: string;      // skill directory path
}

// ─── Skill directory discovery ────────────────────────────────────────────

function getSkillDirs(): string[] {
  return [
    join(homedir(), ".loop", "skills"),
    join(process.cwd(), ".opencode", "skills"),
    join(homedir(), ".config", ".opencode", "skills"),
    join(homedir(), ".agents", "skills"),
  ];
}

// ─── YAML frontmatter parser (lightweight, no deps) ───────────────────────

function parseFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!fmMatch) {
    return { frontmatter: {}, body: content };
  }

  const raw = fmMatch[1];
  const body = fmMatch[2];
  const frontmatter: Record<string, unknown> = {};

  for (const line of raw.split("\n")) {
    const match = line.match(/^(\w[\w-]*)\s*:\s*(.*)$/);
    if (!match) continue;

    const [, key, rawValue] = match;
    let value: unknown = rawValue.trim();

    // Strip quotes
    if (typeof value === "string") {
      value = value.replace(/^["']|["']$/g, "");
    }

    // Parse YAML arrays (inline: [a, b, c])
    if (typeof value === "string" && value.startsWith("[") && value.endsWith("]")) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((s) => s.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    }

    frontmatter[key] = value;
  }

  return { frontmatter, body };
}

// ─── Registry builder ─────────────────────────────────────────────────────

let cachedRegistry: SkillRegistryEntry[] | null = null;

/**
 * Build (or return cached) the skill registry by scanning all skill directories.
 * Skills are deduplicated by name — first source wins (priority order).
 */
export function buildSkillRegistry(): SkillRegistryEntry[] {
  if (cachedRegistry) return cachedRegistry;

  const dirs = getSkillDirs();
  const seen = new Set<string>();
  const registry: SkillRegistryEntry[] = [];

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;

    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      // Support both directory-style (skill-name/SKILL.md) and flat (skill-name.md)
      let skillName: string;
      let skillDir: string;
      let skillFile: string | null = null;

      if (entry.isDirectory()) {
        skillName = entry.name;
        skillDir = join(dir, entry.name);
        const candidates = ["SKILL.md", "skill.md", "index.md", `${entry.name}.md`];
        for (const c of candidates) {
          const p = join(skillDir, c);
          if (existsSync(p)) {
            skillFile = p;
            break;
          }
        }
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        skillName = entry.name.replace(/\.md$/, "");
        skillDir = dir;
        skillFile = join(dir, entry.name);
      } else {
        continue;
      }

      if (!skillFile) continue;

      // Dedup — first source (highest priority) wins
      if (seen.has(skillName)) continue;
      seen.add(skillName);

      let content: string;
      try {
        content = readFileSync(skillFile, "utf-8");
      } catch {
        continue;
      }

      const { frontmatter } = parseFrontmatter(content);

      const description = String(frontmatter.description || "").trim();
      const triggersRaw = frontmatter.triggers;
      let triggers: string[] = [];

      if (Array.isArray(triggersRaw)) {
        triggers = triggersRaw.map(String);
      } else if (typeof triggersRaw === "string") {
        triggers = triggersRaw
          .replace(/[\[\]]/g, "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }

      registry.push({
        name: skillName,
        description,
        triggers,
        source: skillFile,
        dir: skillDir,
      });
    }
  }

  cachedRegistry = registry;
  logger.info(`Skill registry: ${registry.length} skill(s) discovered`, "registry");
  return registry;
}

/**
 * Clear the registry cache. Useful for testing.
 */
export function clearRegistryCache(): void {
  cachedRegistry = null;
}

/**
 * Get a summary of the registry for AI prompt injection.
 * Returns a compact string: "name: description" per line.
 */
export function registryForPrompt(maxEntries: number = 50): string {
  const registry = buildSkillRegistry();
  const lines = registry.slice(0, maxEntries).map((s) => {
    const desc = s.description
      ? s.description.slice(0, 100)
      : s.triggers.length > 0
        ? s.triggers.join(", ")
        : "(no description)";
    return `- ${s.name}: ${desc}`;
  });
  return lines.join("\n");
}

/**
 * Validate a list of skill names against the registry.
 * Returns only the names that exist in the registry.
 */
export function validateSkillNames(names: string[]): string[] {
  const registry = buildSkillRegistry();
  const valid = new Set(registry.map((s) => s.name));
  return names.filter((n) => valid.has(n));
}
