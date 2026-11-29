import type { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { REDIS_EVENTS_CHANNEL } from "@dojs/shared";
import { env } from "../config/env";
import { logger } from "../config/logger";
import { createRedisClient } from "../events/redis";

export function attachSocketIO(httpServer: HttpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    },
  });

  const subscriber = createRedisClient("backend-socket-subscriber");

  const subscribeEvents = async () => {
    try {
      await subscriber.subscribe(REDIS_EVENTS_CHANNEL);
      logger.info({ channel: REDIS_EVENTS_CHANNEL }, "Socket.IO bridge subscribed to Redis events");
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "Failed initial Redis pub/sub subscription");
    }
  };

  subscriber.on("ready", () => {
    void subscribeEvents();
  });

  subscriber.on("message", (channel, message) => {
    if (channel !== REDIS_EVENTS_CHANNEL) return;
    try {
      const parsed = JSON.parse(message) as { type: string; payload: Record<string, unknown> };
      io.emit(parsed.type, parsed.payload);

      if (typeof parsed.payload.executionId === "string") {
        io.to(`execution:${parsed.payload.executionId}`).emit(parsed.type, parsed.payload);
      }
      if (typeof parsed.payload.workerId === "string") {
        io.to(`worker:${parsed.payload.workerId}`).emit(parsed.type, parsed.payload);
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message }, "Invalid event message on Redis pub/sub");
    }
  });

  io.on("connection", (socket) => {
    socket.on("subscribe:execution", (executionId: string) => {
      if (typeof executionId === "string" && executionId) {
        void socket.join(`execution:${executionId}`);
      }
    });
    socket.on("unsubscribe:execution", (executionId: string) => {
      if (typeof executionId === "string" && executionId) {
        void socket.leave(`execution:${executionId}`);
      }
    });
    socket.on("subscribe:worker", (workerId: string) => {
      if (typeof workerId === "string" && workerId) {
        void socket.join(`worker:${workerId}`);
      }
    });
  });

  return {
    io,
    close: async () => {
      await subscriber.quit().catch(() => undefined);
      await io.close();
    },
  };
}
