#!/usr/bin/env tsx

import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { initCommand } from "./commands/init.js";
import { runCommand } from "./commands/run.js";
import { logger } from "./utils/logger.js";

async function main() {
  await yargs(hideBin(process.argv))
    .scriptName("loop")
    .usage("$0 <command> [options]")
    .version("0.1.0")
    .alias("v", "version")

    // loop init
    .command(
      "init",
      "Initialize ~/.loop config and skill directory",
      () => {},
      async () => {
        await initCommand();
      }
    )

    // loop run
    .command(
      "run <task>",
      "Run a single task through the agent pipeline",
      (yargs) => {
        yargs
          .positional("task", {
            describe: "Task description for the agent",
            type: "string",
            demandOption: true,
          })
          .option("skill", {
            alias: "s",
            describe: "Comma-separated skill names to load (e.g. hono,better-auth)",
            type: "string",
          })
          .option("timeout", {
            alias: "t",
            describe: "Timeout in minutes",
            type: "number",
            default: 10,
          });
      },
      async (argv) => {
        const skills = argv.skill
          ? (argv.skill as string).split(",").map((s: string) => s.trim())
          : undefined;

        await runCommand({
          task: argv.task as string,
          skills,
          timeout: argv.timeout as number,
        });
      }
    )

    // loop add (placeholder for Phase 2)
    .command(
      "add <task>",
      "Add a task to the queue (coming in Phase 2)",
      () => {},
      () => {
        logger.info("Queue system coming in Phase 2. For now, use `loop run`.");
      }
    )

    // loop start (placeholder for Phase 2)
    .command(
      "start",
      "Start the worker pool (coming in Phase 2)",
      () => {},
      () => {
        logger.info("Worker pool coming in Phase 2. For now, use `loop run`.");
      }
    )

    // loop stop (placeholder for Phase 2)
    .command(
      "stop",
      "Stop the worker pool (coming in Phase 2)",
      () => {},
      () => {
        logger.info("Worker pool coming in Phase 2.");
      }
    )

    // loop status (placeholder for Phase 2)
    .command(
      "status",
      "Show queue and worker status (coming in Phase 2)",
      () => {},
      () => {
        logger.info("Status dashboard coming in Phase 2.");
      }
    )

    // loop skill (placeholder for Phase 2)
    .command(
      "skill",
      "Manage skills (coming in Phase 2)",
      () => {},
      () => {
        logger.info("Skill management coming in Phase 2. Skills live in ~/.loop/skills/");
      }
    )

    // loop serve (placeholder for Phase 3)
    .command(
      "serve",
      "Start the web dashboard (coming in Phase 3)",
      () => {},
      () => {
        logger.info("Web dashboard coming in Phase 3.");
      }
    )

    .demandCommand(1, "Use `loop --help` to see available commands.")
    .strict()
    .help()
    .alias("h", "help")
    .parseAsync();
}

main().catch((err) => {
  logger.error(String(err));
  process.exit(1);
});
