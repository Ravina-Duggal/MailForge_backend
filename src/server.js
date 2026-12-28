import http from "http";
import { createApp } from "./app.js";
import { connectDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { getRedisConnection } from "./config/redis.js";
import { bootstrapCampaignQueue } from "./services/campaignQueueV2.js";
import { startEmailWorker } from "./queues/emailWorker.js";
import { startReputationMonitor } from "./services/reputationMonitor.js";
import { startWarmupEngine } from "./services/warmupEngine.js";
import { startConnectionCleanupJob } from "./services/connectionCleanup.js";
import { initSocket } from "./socket.js";

async function startServer() {
  // Connect to MongoDB
  await connectDatabase(env.mongoUri);

  // Connect to Redis and start BullMQ worker
  try {
    getRedisConnection();
    startEmailWorker(5);
    console.log("[Server] BullMQ email worker started");
  } catch (err) {
    console.warn("[Server] Redis not available, falling back to in-memory queue:", err.message);
    // Fall back to legacy queue if Redis isn't available
    const { bootstrapCampaignQueue: legacyBootstrap } = await import("./services/campaignQueue.js");
    await legacyBootstrap();
  }

  // Bootstrap pending campaigns into BullMQ
  await bootstrapCampaignQueue();

  // Start reputation monitor (auto-pauses damaged senders)
  startReputationMonitor();

  // Start warmup engine (sends warmup emails on schedule)
  startWarmupEngine();

  // Start cleanup job for expired connections
  startConnectionCleanupJob();

  const app = createApp();
  const server = http.createServer(app);

  // Initialize WebSockets
  initSocket(server);

  server.listen(env.port, () => {
    console.log(`Backend running on http://localhost:${env.port}`);
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.log("\n[Server] Shutting down gracefully...");
    const { stopEmailWorker } = await import("./queues/emailWorker.js");
    const { closeRedisConnection } = await import("./config/redis.js");
    const { stopReputationMonitor } = await import("./services/reputationMonitor.js");
    const { stopWarmupEngine } = await import("./services/warmupEngine.js");
    stopReputationMonitor();
    stopWarmupEngine();
    await stopEmailWorker();
    await closeRedisConnection();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000);
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer().catch((error) => {
  console.error("Unable to start backend:", error);
  process.exit(1);
});
