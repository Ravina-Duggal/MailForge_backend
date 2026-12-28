import IORedis from "ioredis";
import { env } from "./env.js";

let connection = null;
let lastErrorLog = 0;

export function getRedisConnection() {
  if (!connection) {
    connection = new IORedis(env.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      retryStrategy(times) {
        // Exponential backoff with a cap of 10 seconds
        return Math.min(times * 1000, 10000);
      }
    });

    connection.on("error", (err) => {
      const now = Date.now();
      if (now - lastErrorLog > 30000) { // Log at most once every 30 seconds
        console.warn("[Redis] Connection warning (retrying in background):", err.message);
        lastErrorLog = now;
      }
    });

    connection.on("connect", () => {
      console.log("[Redis] Connected successfully to queue store");
    });
  }

  return connection;
}

export async function closeRedisConnection() {
  if (connection) {
    await connection.quit();
    connection = null;
  }
}
