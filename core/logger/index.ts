import pino from "pino";

// Centralized structured logger. Every module imports this rather than
// calling console.log directly so log shape stays consistent and can be
// shipped to a log aggregator later without touching call sites.
const isProd = process.env.NODE_ENV === "production";

export const logger = pino({
  level: process.env.LOG_LEVEL || "info",
  transport: isProd
    ? undefined
    : {
        target: "pino-pretty",
        options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" },
      },
});

export function childLogger(scope: string) {
  return logger.child({ scope });
}
