import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse, stringify } from "yaml";

export interface AgentBackend {
  command: string;
}

export interface LoopConfig {
  workers: number;
  default_agent: string;
  fallback_agent: string;
  skill_sources: string[];
  auto_load_skills: boolean;
  max_retries: number;
  timeout_minutes: number;
  strategist_mode: "heuristic" | "ai" | "hybrid";
  agent?: {
    default: string;
    backends: Record<string, AgentBackend>;
  };
}

const LOOP_DIR = join(homedir(), ".loop");
const CONFIG_PATH = join(LOOP_DIR, "config.yaml");

export const DEFAULT_CONFIG: LoopConfig = {
  workers: 3,
  default_agent: "opencode",
  fallback_agent: "claude-code",
  skill_sources: [
    "~/.loop/skills",
    ".opencode/skills",
    "~/.config/.opencode/skills",
    "~/.agents/skills",
  ],
  auto_load_skills: true,
  max_retries: 2,
  timeout_minutes: 10,
  strategist_mode: "hybrid",
  agent: {
    default: "opencode",
    backends: {
      opencode: {
        command: "opencode run",
      },
      "claude-code": {
        command: "claude -p",
      },
    },
  },
};

export function getLoopDir(): string {
  return LOOP_DIR;
}

export function getSkillsDir(): string {
  return join(LOOP_DIR, "skills");
}

export function readConfig(): LoopConfig {
  if (!existsSync(CONFIG_PATH)) {
    return DEFAULT_CONFIG;
  }
  const raw = readFileSync(CONFIG_PATH, "utf-8");
  return { ...DEFAULT_CONFIG, ...parse(raw) } as LoopConfig;
}

export function writeConfig(config: LoopConfig): void {
  if (!existsSync(LOOP_DIR)) {
    mkdirSync(LOOP_DIR, { recursive: true });
  }
  writeFileSync(CONFIG_PATH, stringify(config), "utf-8");
}

export function configExists(): boolean {
  return existsSync(CONFIG_PATH);
}
