import http from "http";
import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { prisma } from "./db/prisma";
import { closeRedisConnections } from "./events/redis";
import { attachSocketIO } from "./sockets/socketBridge";

async function main() {
  const app = createApp();
  const server = http.createServer(app);
  const socketBridge = attachSocketIO(server);

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "DOJS Backend API listening");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down DOJS Backend API...");
    server.close();
    await socketBridge.close();
    await closeRedisConnections();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  logger.error({ err }, "Fatal startup error in DOJS Backend API");
  process.exit(1);
});
