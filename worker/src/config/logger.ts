import pino from "pino";
import { env } from "./env";

export const logger = pino({
  name: `dojs-worker:${env.workerCode}`,
  level: env.NODE_ENV === "test" ? "silent" : "info",
});
