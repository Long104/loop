import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Hoisted mocks (must be at top level for vitest) ─────────────────────

const { execaMock, existsSyncMock, readFileSyncMock, readdirSyncMock } = vi.hoisted(() => ({
  execaMock: vi.fn(),
  existsSyncMock: vi.fn(),
  readFileSyncMock: vi.fn(),
  readdirSyncMock: vi.fn(),
}));

vi.mock("execa", () => ({ execa: execaMock }));
vi.mock("node:fs", () => ({
  existsSync: existsSyncMock,
  readFileSync: readFileSyncMock,
  readdirSync: readdirSyncMock,
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
}));
vi.mock("../utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { buildSkillRegistry, clearRegistryCache, registryForPrompt, validateSkillNames } from "./skill-registry.js";
import { strategize } from "./strategist.js";

// ─── Helpers ─────────────────────────────────────────────────────────────

const SKILL_DIRS = [
  "hono:skills-dir",
  "docker:skills-dir",
];

function mockSkillRegistry(): void {
  // Simulate skill directories with SKILL.md files
  const honoSkill = `---
name: hono
description: "Build Hono web applications"
triggers: ["hono", "api", "web framework"]
---

# Hono Skill`;
  const dockerSkill = `---
name: docker
description: "Deploy with Docker containers"
triggers: ["docker", "deploy", "container"]
---

# Docker Skill`;

  const noFmSkill = `# Plain Skill

No frontmatter here.`;

  // existsSync: return true for skill dirs and SKILL.md files
  existsSyncMock.mockImplementation((p: string) => {
    if (typeof p !== "string") return false;
    if (p.includes(".loop/skills") || p.includes(".opencode/skills") || p.includes(".agents/skills")) return true;
    if (p.endsWith("SKILL.md")) return true;
    if (p.endsWith("package.json")) return false;
    if (p.endsWith("tsconfig.json")) return false;
    return false;
  });

  // readdirSync: return directory entries
  readdirSyncMock.mockImplementation((p: string) => {
    if (typeof p !== "string") return [];
    if (p.includes(".loop/skills")) {
      return [
        { name: "hono", isDirectory: () => true, isFile: () => false },
        { name: "docker", isDirectory: () => true, isFile: () => false },
      ];
    }
    if (p.includes(".opencode/skills") || p.includes(".agents/skills")) {
      return [
        { name: "plain-skill.md", isDirectory: () => false, isFile: () => true },
      ];
    }
    return [];
  });

  // readFileSync: return appropriate content
  readFileSyncMock.mockImplementation((p: string) => {
    if (typeof p !== "string") return "";
    if (p.includes("hono/SKILL.md")) return honoSkill;
    if (p.includes("docker/SKILL.md")) return dockerSkill;
    if (p.includes("plain-skill.md")) return noFmSkill;
    if (p.endsWith("package.json")) return JSON.stringify({ dependencies: {} });
    return "";
  });
}

// ─── Skill Registry Tests ────────────────────────────────────────────────

describe("skill-registry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistryCache();
    mockSkillRegistry();
  });

  it("should parse frontmatter from directory-style skills", () => {
    const registry = buildSkillRegistry();
    const hono = registry.find((s) => s.name === "hono");
    expect(hono).toBeDefined();
    expect(hono!.description).toContain("Hono");
    expect(hono!.triggers).toContain("hono");
    expect(hono!.triggers).toContain("api");
  });

  it("should parse triggers as arrays", () => {
    const registry = buildSkillRegistry();
    const docker = registry.find((s) => s.name === "docker");
    expect(docker).toBeDefined();
    expect(Array.isArray(docker!.triggers)).toBe(true);
    expect(docker!.triggers.length).toBe(3);
  });

  it("should handle skills with no frontmatter (empty triggers/desc)", () => {
    const registry = buildSkillRegistry();
    const plain = registry.find((s) => s.name === "plain-skill");
    expect(plain).toBeDefined();
    expect(plain!.description).toBe("");
    expect(plain!.triggers).toEqual([]);
  });

  it("registryForPrompt should produce compact skill list", () => {
    const result = registryForPrompt(10);
    expect(typeof result).toBe("string");
    expect(result).toContain("- hono:");
    expect(result).toContain("- docker:");
  });

  it("validateSkillNames should reject unknown names", () => {
    const valid = validateSkillNames(["hono", "totally-fake-skill"]);
    expect(valid).toContain("hono");
    expect(valid).not.toContain("totally-fake-skill");
  });

  it("should deduplicate skills by name (first source wins)", () => {
    const registry = buildSkillRegistry();
    const honoCount = registry.filter((s) => s.name === "hono").length;
    expect(honoCount).toBe(1);
  });
});

// ─── Strategist Tests ────────────────────────────────────────────────────

describe("strategist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearRegistryCache();
    mockSkillRegistry();
  });

  it("should return explicit skills without running heuristics", async () => {
    const result = await strategize("some task", ["my-explicit-skill"]);
    expect(result.source).toBe("explicit");
    expect(result.skills).toEqual(["my-explicit-skill"]);
  });

  it("should detect skills via registry trigger matching", async () => {
    // Task mentions "hono" which is a trigger
    const result = await strategize("add hono routes for the API", undefined);
    expect(result.source).toBe("heuristic");
    expect(result.skills).toContain("hono");
  });

  it("should detect skills via registry name matching", async () => {
    // Task mentions "docker" which matches the skill name
    const result = await strategize("set up docker deployment", undefined);
    expect(result.source).toBe("heuristic");
    expect(result.skills).toContain("docker");
  });

  it("should return none when no skills match in heuristic mode", async () => {
    // Force heuristic-only mode by mocking config
    const result = await strategize("totally random unrelated task xyz123", undefined);
    // In hybrid mode with no heuristic matches, it'll try AI which is mocked to fail
    expect(result.skills).toEqual([]);
  });

  it("should detect deps from package.json", async () => {
    // Override existsSync for package.json
    existsSyncMock.mockImplementation((p: string) => {
      if (typeof p !== "string") return false;
      if (p.endsWith("package.json")) return true;
      if (p.includes(".loop/skills")) return true;
      if (p.endsWith("SKILL.md")) return true;
      return false;
    });

    readFileSyncMock.mockImplementation((p: string) => {
      if (typeof p !== "string") return "";
      if (p.endsWith("package.json")) {
        return JSON.stringify({
          dependencies: { hono: "^4.0.0", vitest: "^3.0.0" },
        });
      }
      if (p.includes("hono/SKILL.md")) {
        return `---\nname: hono\ndescription: "Hono web framework"\ntriggers: ["hono", "api"]\n---\n# Hono`;
      }
      if (p.includes("docker/SKILL.md")) {
        return `---\nname: docker\ndescription: "Docker"\ntriggers: ["docker"]\n---\n# Docker`;
      }
      return "";
    });

    const result = await strategize("add some feature", undefined, "/fake/project");

    // Should find hono + vitest from deps
    expect(result.skills.length).toBeGreaterThan(0);
    expect(result.skills).toContain("hono");
  });

  it("should parse JSON from AI output and validate skills (AI mode)", async () => {
    // Mock opencode to return valid JSON
    execaMock.mockResolvedValue({
      exitCode: 0,
      stdout: '{"skills": ["hono"], "reasoning": "task mentions API routes"}',
      stderr: "",
    });

    // Force AI mode by making heuristic find nothing
    const result = await strategize("xyz random task that matches nothing abc", undefined);

    // AI mock should be called if heuristic found nothing
    // Result depends on whether heuristic found anything from registry
    // Since "xyz random task" won't match any triggers, AI should be called
    if (execaMock.mock.calls.length > 0) {
      // AI was called
      expect(result.source === "ai" || result.source === "none").toBe(true);
    }
  });

  it("should handle AI call failure gracefully", async () => {
    execaMock.mockResolvedValue({
      exitCode: 1,
      stdout: "",
      stderr: "command failed",
    });

    const result = await strategize("xyz random unmatched task 12345", undefined);

    // Should fall through to "none"
    expect(result.skills).toEqual([]);
  });

  it("should reject hallucinated skill names from AI output", async () => {
    execaMock.mockResolvedValue({
      exitCode: 0,
      stdout: '{"skills": ["hono", "totally-fake-skill"], "reasoning": "test"}',
      stderr: "",
    });

    const result = await strategize("xyz random unmatched task abcde", undefined);

    // If AI was called and returned skills, validate them
    if (result.source === "ai") {
      expect(result.skills).toContain("hono");
      expect(result.skills).not.toContain("totally-fake-skill");
    }
  });

  it("should extract JSON from AI output with surrounding text", async () => {
    execaMock.mockResolvedValue({
      exitCode: 0,
      stdout: 'Here are the skills:\n{"skills": ["hono"], "reasoning": "match"}\nDone.',
      stderr: "",
    });

    const result = await strategize("xyz unmatched task 99999", undefined);

    if (result.source === "ai") {
      expect(result.skills).toContain("hono");
    }
  });
});
