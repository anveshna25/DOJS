import pino from "pino";
import { env } from "./env";

export const logger = pino({
  name: "dojs-backend",
  level: env.NODE_ENV === "test" ? "silent" : "info",
});
