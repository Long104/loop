import { describe, it, expect, vi, beforeEach } from "vitest";
import type { WeaverResult } from "./weaver.js";

const { execaMock, existsSyncMock } = vi.hoisted(() => {
  const execa = vi.fn();
  const existsSync = vi.fn();
  return { execaMock: execa, existsSyncMock: existsSync };
});

vi.mock("execa", () => ({ execa: execaMock }));
vi.mock("node:fs", () => ({ existsSync: existsSyncMock }));
vi.mock("../utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const { critique } = await import("./critic.js");

const baseWeaverResult: WeaverResult = {
  success: true,
  output: "Task completed. Created 3 files.",
  exitCode: 0,
  durationMs: 15000,
  agentUsed: "opencode",
};

function mockGitStatus(stdout: string, exitCode = 0) {
  execaMock.mockResolvedValue({ exitCode, stdout, stderr: "" });
}

beforeEach(() => {
  vi.clearAllMocks();
  execaMock.mockReset();
  existsSyncMock.mockReset();
});

describe("critique", () => {
  describe("logger calls", () => {
    it("logs agent completion with duration and exit code", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(false);
      const { logger } = await import("../utils/logger.js");
      await critique({ ...baseWeaverResult, durationMs: 3000, exitCode: 0 });
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("3.0s"),
        "critic",
      );
    });

    it("logs file change count when git status returns changes", async () => {
      mockGitStatus(" M a.ts\n M b.ts\n M c.ts\n");
      existsSyncMock.mockReturnValue(false);
      const { logger } = await import("../utils/logger.js");
      await critique(baseWeaverResult);
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("3 file change(s)"),
        "critic",
      );
    });

    it("logs successful tsc compilation", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(true);
      const { logger } = await import("../utils/logger.js");
      execaMock
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" })
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" });
      await critique(baseWeaverResult);
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining("compiled successfully"),
        "critic",
      );
    });
  });

  describe("edge cases", () => {
    it("handles success=false with null output (slice on null)", async () => {
      const result = await critique({
        ...baseWeaverResult,
        success: false,
        output: null as unknown as string,
      });
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("Agent process failed");
    });

    it("handles success=false with undefined output", async () => {
      const result = await critique({
        ...baseWeaverResult,
        success: false,
        output: undefined as unknown as string,
      });
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("Agent process failed");
    });

    it("truncates long output in failure feedback to 500 chars", async () => {
      const longOutput = "x".repeat(2000);
      const result = await critique({
        ...baseWeaverResult,
        success: false,
        exitCode: 1,
        output: longOutput,
      });
      expect(result.passed).toBe(false);
      expect(result.feedback.length).toBeLessThan(1000);
      expect(result.feedback).toContain("xxx");
    });

    it("handles git status with trailing empty lines", async () => {
      mockGitStatus(" M a.ts\n\n\n");
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      expect(result.feedback).toContain("Changed files: 1");
    });

    it("fails when output contains only non-printable / zero-width characters", async () => {
      const result = await critique({
        ...baseWeaverResult,
        output: "\0\0\0",
      });
      expect(result.passed).toBe(false);
      expect(result.feedback).toBe("Agent produced no meaningful output.");
    });
  });
  describe("Check 1 — exit code", () => {
    it("fails when agent process fails with non-zero exit code", async () => {
      const result = await critique({ ...baseWeaverResult, success: false, exitCode: 1 });
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("Agent process failed");
      expect(result.feedback).toContain("exit code 1");
    });

    it("fails when exitCode is null", async () => {
      const result = await critique({ ...baseWeaverResult, success: false, exitCode: null });
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("Agent process failed");
      expect(result.feedback).toContain("exit code null");
    });
  });

  describe("Check 2 — meaningful output", () => {
    it("fails when output is empty string", async () => {
      const result = await critique({ ...baseWeaverResult, output: "" });
      expect(result.passed).toBe(false);
      expect(result.feedback).toBe("Agent produced no meaningful output.");
    });

    it("fails when output is only whitespace", async () => {
      const result = await critique({ ...baseWeaverResult, output: "   \n  \t  " });
      expect(result.passed).toBe(false);
      expect(result.feedback).toBe("Agent produced no meaningful output.");
    });

    it("fails when output is under 10 characters", async () => {
      const result = await critique({ ...baseWeaverResult, output: "123456789" });
      expect(result.passed).toBe(false);
      expect(result.feedback).toBe("Agent produced no meaningful output.");
    });

    it("passes when output is exactly 10 characters (boundary)", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(false);
      const result = await critique({ ...baseWeaverResult, output: "1234567890" });
      expect(result.passed).toBe(true);
    });

    it("fails when output is null or undefined", async () => {
      const r1 = await critique({ ...baseWeaverResult, output: null as unknown as string });
      expect(r1.passed).toBe(false);
      expect(r1.feedback).toBe("Agent produced no meaningful output.");
      const r2 = await critique({ ...baseWeaverResult, output: undefined as unknown as string });
      expect(r2.passed).toBe(false);
    });
  });

  describe("Check 3 — error pattern scan", () => {
    const patterns = [
      ["TypeScript error", "error ts2345"],
      ["SyntaxError", "SyntaxError: Unexpected token"],
      ["ReferenceError", "ReferenceError: x is not defined"],
      ["TypeError", "TypeError: Cannot read property"],
      ["command failed", "Command failed with exit code 1"],
      ["compilation failed", "Compilation failed"],
      ["zsh command not found", "zsh: command not found: foo"],
      ["bash command not found", "bash: command not found: foo"],
    ] as const;

    for (const [label, text] of patterns) {
      it(`detects "${label}" in output`, async () => {
        const result = await critique({ ...baseWeaverResult, output: text });
        expect(result.passed).toBe(false);
        expect(result.feedback).toContain("Error pattern detected");
      });
    }

    it("returns first matching error pattern", async () => {
      const result = await critique({
        ...baseWeaverResult,
        output: "Some text error ts9999 more text SyntaxError here",
      });
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("error ts9999");
    });

    it("matches patterns case-insensitively", async () => {
      const upper = await critique({ ...baseWeaverResult, output: "ERROR TS9999" });
      expect(upper.passed).toBe(false);
      expect(upper.feedback).toContain("ERROR TS9999");

      const mixed = await critique({ ...baseWeaverResult, output: "ReferenceError" });
      expect(mixed.passed).toBe(false);
    });

    it("does not match normal output without error patterns", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(false);
      const result = await critique({ ...baseWeaverResult, output: "All good. No errors here." });
      expect(result.passed).toBe(true);
    });
  });

  describe("Check 4 — git status", () => {
    it("passes and reports 0 changed files when git status is clean", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      expect(result.feedback).toContain("Changed files: 0");
    });

    it("passes and reports file change count", async () => {
      mockGitStatus(" M src/test.ts\n?? new-file.ts\n");
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      expect(result.feedback).toContain("Changed files: 2");
    });

    it("handles git status with non-zero exit code gracefully", async () => {
      execaMock.mockResolvedValue({ exitCode: 128, stdout: "", stderr: "fatal: not a git repository" });
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
    });

    it("handles git execa rejection gracefully", async () => {
      execaMock.mockRejectedValue(new Error("ENOENT"));
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
    });

    it("uses custom cwd for git status", async () => {
      mockGitStatus(" M src/test.ts\n");
      existsSyncMock.mockReturnValue(false);
      await critique(baseWeaverResult, "/custom/path");
      expect(execaMock).toHaveBeenCalledWith("git", ["status", "--porcelain"], {
        reject: false,
        cwd: "/custom/path",
      });
    });
  });

  describe("Check 5 — project compilation", () => {
    it("runs tsc when tsconfig.json exists and typecheck passes", async () => {
      mockGitStatus(" M src/test.ts\n");
      existsSyncMock.mockReturnValue(true);
      execaMock
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" })
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" });
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      expect(execaMock).toHaveBeenCalledWith("npx", ["tsc", "--noEmit"], {
        reject: false,
        cwd: process.cwd(),
      });
    });

    it("fails when tsc typecheck fails", async () => {
      mockGitStatus(" M src/test.ts\n");
      existsSyncMock.mockReturnValue(true);
      execaMock
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" })
        .mockResolvedValueOnce({ exitCode: 2, stdout: "src/test.ts(1,1): error TS2323", stderr: "" });
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(false);
      expect(result.feedback).toContain("compilation failed");
      expect(result.feedback).toContain("TS2323");
    });

    it("skips tsc when tsconfig.json does not exist", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(false);
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      const tscCalls = execaMock.mock.results.filter(
        (r) => Array.isArray(r.value) && r.value[0] === "npx",
      );
      expect(tscCalls).toHaveLength(0);
    });

    it("handles tsc execa rejection gracefully (logger.warn path)", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(true);
      execaMock
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" })
        .mockRejectedValueOnce(new Error("ENOENT tsc not found"));
      const { logger } = await import("../utils/logger.js");
      const result = await critique(baseWeaverResult);
      expect(result.passed).toBe(true);
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining("typecheck compilation"),
        "critic",
      );
    });

    it("uses custom cwd for tsc typecheck", async () => {
      mockGitStatus("");
      existsSyncMock.mockReturnValue(true);
      execaMock
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" })
        .mockResolvedValueOnce({ exitCode: 0, stdout: "", stderr: "" });
      await critique(baseWeaverResult, "/custom/path");
      expect(execaMock).toHaveBeenCalledWith("npx", ["tsc", "--noEmit"], {
        reject: false,
        cwd: "/custom/path",
      });
    });
  });

  describe("integration — short-circuit behavior", () => {
    it("short-circuits on exit code check before running git or tsc", async () => {
      const result = await critique({ ...baseWeaverResult, success: false, exitCode: 1 });
      expect(execaMock).not.toHaveBeenCalled();
      expect(result.passed).toBe(false);
    });

    it("short-circuits on output check before running git or tsc", async () => {
      const result = await critique({ ...baseWeaverResult, output: "" });
      expect(execaMock).not.toHaveBeenCalled();
      expect(result.passed).toBe(false);
    });

    it("short-circuits on error pattern before running git or tsc", async () => {
      const result = await critique({ ...baseWeaverResult, output: "SyntaxError in file.ts" });
      expect(execaMock).not.toHaveBeenCalled();
      expect(result.passed).toBe(false);
    });
  });
});
