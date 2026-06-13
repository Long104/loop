#!/usr/bin/env tsx

import yargs from "yargs";
import { hideBin } from "yargs/helpers";
import { initCommand } from "./commands/init.js";
import { runCommand } from "./commands/run.js";
import { historyCommand } from "./commands/history.js";
import { addCommand } from "./commands/add.js";
import { startCommand } from "./commands/start.js";
import { stopCommand } from "./commands/stop.js";
import { statusCommand } from "./commands/status.js";
import { logsCommand } from "./commands/logs.js";
import { serveCommand } from "./commands/serve.js";
import { listCommand } from "./commands/list.js";
import { cancelCommand } from "./commands/cancel.js";
import { deleteCommand } from "./commands/delete.js";
import { logger } from "./utils/logger.js";

async function main() {
  await yargs(hideBin(process.argv))
    .scriptName("loop")
    .usage("$0 <command> [options]")
    .version("0.1.1")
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

    // loop history
    .command(
      "history",
      "Show past task execution history",
      () => {},
      async () => {
        await historyCommand();
      }
    )

    // loop add
    .command(
      "add <task>",
      "Add a task to the queue",
      (yargs) => {
        yargs
          .positional("task", {
            describe: "Task description for the agent",
            type: "string",
            demandOption: true,
          })
          .option("priority", {
            alias: "p",
            describe: "Priority of the task (higher runs first)",
            type: "number",
            default: 0,
          });
      },
      async (argv) => {
        await addCommand({
          task: argv.task as string,
          priority: argv.priority as number,
        });
      }
    )

    // loop start
    .command(
      "start",
      "Start the background worker pool",
      () => {},
      async () => {
        await startCommand();
      }
    )

    // loop stop
    .command(
      "stop",
      "Stop the background worker pool",
      () => {},
      async () => {
        await stopCommand();
      }
    )

    // loop status
    .command(
      "status",
      "Show queue and worker status",
      () => {},
      async () => {
        await statusCommand();
      }
    )

    // loop logs
    .command(
      "logs <taskId>",
      "Show execution logs for a task ID",
      (yargs) => {
        yargs.positional("taskId", {
          describe: "The ID of the task to view logs for",
          type: "string",
          demandOption: true,
        });
      },
      async (argv) => {
        await logsCommand(argv.taskId as string);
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

    // loop serve
    .command(
      "serve",
      "Start the web dashboard",
      () => {},
      async () => {
        await serveCommand();
      }
    )

    // loop list
    .command(
      "list",
      "Show tasks grouped by status",
      () => {},
      async () => {
        await listCommand();
      }
    )

    // loop cancel
    .command(
      "cancel <id>",
      "Cancel a pending or running task (moves to failed)",
      (yargs) => {
        yargs.positional("id", {
          describe: "Task ID to cancel",
          type: "string",
          demandOption: true,
        });
      },
      async (argv) => {
        await cancelCommand(argv.id as string);
      }
    )

    // loop delete
    .command(
      "delete <id>",
      "Permanently delete a task from the database",
      (yargs) => {
        yargs.positional("id", {
          describe: "Task ID to delete",
          type: "string",
          demandOption: true,
        });
      },
      async (argv) => {
        await deleteCommand(argv.id as string);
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
