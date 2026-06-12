import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { intro, outro, isCancel, cancel } from "@clack/prompts";
import pc from "picocolors";
import { getLoopDir, getSkillsDir, writeConfig, DEFAULT_CONFIG } from "../utils/config.js";
import { logger } from "../utils/logger.js";

const DEFAULT_SKILLS: Record<string, string> = {
  "hono.md": `---
name: hono
description: "Build Hono web applications — routing, middleware, validation"
triggers:
  - "hono"
  - "hono/*"
  - "hono in dependencies"
---

# Hono Skill

## When to use
Building web APIs or full-stack apps with the Hono framework.

## Architecture patterns
- Use \`new Hono()\` as the root app
- Group routes with \`.route("/prefix", router)\`
- Middleware chain with \`app.use("*", cors())\`
- Validation with zod + @hono/zod-openapi

## Response patterns
- \`c.json()\` for JSON responses
- \`c.text()\` for plain text
- \`c.html()\` for HTML
- \`c.redirect()\` for redirects

## Error handling
- \`app.onError()\` for global error handling
- \`app.notFound()\` for 404s
- Wrap handlers in try/catch for async errors

## Testing
- Use \`hono/testing\` — \`app.request(url)\` pattern
- Test middleware chains independently
`,
  "better-auth.md": `---
name: better-auth
description: "TypeScript authentication with Better Auth — email/password, OAuth, sessions"
triggers:
  - "better-auth"
  - "auth"
  - "login"
  - "authentication"
---

# Better Auth Skill

## When to use
Adding authentication to a TypeScript/JavaScript web app.

## Setup
- Install: \`pnpm add better-auth\`
- Create \`auth.ts\` with Better Auth server config
- Use database adapters for session storage

## Patterns
- Email/password auth with \`emailPassword\` plugin
- OAuth with \`oauth\` provider config
- Session management with \`getSession()\`
- Protect routes with auth middleware
`,
};

export async function initCommand(): Promise<void> {
  intro(pc.cyan(" loop init "));

  const loopDir = getLoopDir();
  const skillsDir = getSkillsDir();

  // Create ~/.loop/ directory
  if (!existsSync(loopDir)) {
    mkdirSync(loopDir, { recursive: true });
    logger.info(`Created ${loopDir}`);
  } else {
    logger.info(`${loopDir} already exists`);
  }

  // Create ~/.loop/skills/ directory
  if (!existsSync(skillsDir)) {
    mkdirSync(skillsDir, { recursive: true });
    logger.info(`Created ${skillsDir}`);
  } else {
    logger.info(`${skillsDir} already exists`);
  }

  // Write default config
  writeConfig(DEFAULT_CONFIG);
  logger.info(`Written config: ${join(loopDir, "config.yaml")}`);

  // Write default skills
  for (const [filename, content] of Object.entries(DEFAULT_SKILLS)) {
    const skillPath = join(skillsDir, filename);
    if (!existsSync(skillPath)) {
      writeFileSync(skillPath, content, "utf-8");
      logger.info(`Created default skill: ${filename}`);
    } else {
      logger.info(`Skill already exists: ${filename} (skipped)`);
    }
  }

  outro(
    pc.green("✓ Loop initialized.\n") +
    pc.dim(`  Config:  ~/.loop/config.yaml\n  Skills:  ~/.loop/skills/\n  Edit config to customize workers, timeout, etc.`)
  );
}
