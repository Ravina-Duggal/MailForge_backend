import fs from "fs";
import path from "path";
import { ConnectionRoom } from "../models/ConnectionRoom.js";
import { ConnectionMessage } from "../models/ConnectionMessage.js";
import { getIO } from "../socket.js";

export function startConnectionCleanupJob() {
  // Run every 1 minute
  setInterval(async () => {
    try {
      const now = new Date();

      // Find active rooms that have expired
      const expiredRooms = await ConnectionRoom.find({
        status: "active",
        expiresAt: { $lte: now }
      });

      for (const room of expiredRooms) {
        room.status = "expired";
        await room.save();

        try {
          const io = getIO();
          io.to(room.connectionCode).emit("room_expired", {
            message: "This connection has expired and is now closed."
          });
          io.in(room.connectionCode).disconnectSockets(true);
        } catch(e) {
          console.error("Failed to disconnect sockets for expired room", e);
        }

        // ALWAYS delete temporary files immediately when room expires
        const fileMessages = await ConnectionMessage.find({
          room: room._id,
          type: "file"
        });

        for (const msg of fileMessages) {
          if (msg.fileMetadata && msg.fileMetadata.storagePath) {
            const filePath = path.resolve(msg.fileMetadata.storagePath);
            if (fs.existsSync(filePath)) {
              fs.unlinkSync(filePath);
            }
          }
          
          // Clear the URL to prevent broken download links in history
          if (room.isStorageEnabled) {
            msg.content = null;
            await msg.save();
          }
        }
        
        // Note: Text messages will automatically be deleted by MongoDB's TTL index
        // because we set expiresAt on creation when storage is disabled.
      }
    } catch (err) {
      console.error("Error in connection cleanup job:", err);
    }
  }, 60 * 1000);
}
