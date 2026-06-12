import pc from "picocolors";

export type LogLevel = "info" | "warn" | "error" | "debug";

const PREFIXES: Record<LogLevel, string> = {
  info: pc.cyan("ℹ"),
  warn: pc.yellow("⚠"),
  error: pc.red("✖"),
  debug: pc.gray("◆"),
};

export function log(level: LogLevel, message: string, scope?: string): void {
  const timestamp = new Date().toLocaleTimeString();
  const prefix = PREFIXES[level];
  const scopeTag = scope ? ` ${pc.magenta(`[${scope}]`)}` : "";
  console.error(`${pc.gray(`[${timestamp}]`)} ${prefix}${scopeTag} ${message}`);
}

export const logger = {
  info: (msg: string, scope?: string) => log("info", msg, scope),
  warn: (msg: string, scope?: string) => log("warn", msg, scope),
  error: (msg: string, scope?: string) => log("error", msg, scope),
  debug: (msg: string, scope?: string) => log("debug", msg, scope),
};
