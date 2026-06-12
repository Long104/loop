import pc from "picocolors";

export type LogLevel = "info" | "warn" | "error" | "debug";

const PREFIXES: Record<LogLevel, string> = {
  info: pc.cyan("ℹ"),
  warn: pc.yellow("⚠"),
  error: pc.red("✖"),
  debug: pc.gray("◆"),
};

export function log(level: LogLevel, message: string): void {
  const timestamp = new Date().toLocaleTimeString();
  const prefix = PREFIXES[level];
  console.error(`${pc.gray(`[${timestamp}]`)} ${prefix} ${message}`);
}

export const logger = {
  info: (msg: string) => log("info", msg),
  warn: (msg: string) => log("warn", msg),
  error: (msg: string) => log("error", msg),
  debug: (msg: string) => log("debug", msg),
};
