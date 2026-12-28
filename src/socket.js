import { Server } from "socket.io";
import { env } from "./config/env.js";
import { ConnectionRoom } from "./models/ConnectionRoom.js";

let io;

export function initSocket(server) {
  io = new Server(server, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const allowedOrigins = env.corsOrigin.split(",").map(o => o.trim().replace(/\/$/, ""));
        const normalizedOrigin = origin.replace(/\/$/, "");
        if (
          allowedOrigins.includes(normalizedOrigin) ||
          allowedOrigins.includes("*") ||
          /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)
        ) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      methods: ["GET", "POST"],
      credentials: true
    }
  });

  io.on("connection", (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // Join user's personal room for campaign updates
    socket.on("join_user", ({ userId }) => {
      if (userId) {
        socket.join(`user:${userId}`);
        socket.userId = userId;
      }
    });

    // Join a specific room
    socket.on("join_room", async ({ connectionCode, userId }) => {
      try {
        const room = await ConnectionRoom.findOne({ connectionCode });
        
        if (!room) {
          return socket.emit("error", { message: "Connection room not found" });
        }
        
        if (room.status === "expired" || new Date() > room.expiresAt) {
          return socket.emit("room_expired", { message: "This connection has expired." });
        }

        // Authorize socket join
        const isAllowed = room.participants.some(p => p.toString() === String(userId || ''));
        if (!isAllowed) {
          return socket.emit("error", { message: "You are not authorized to join this connection room." });
        }

        socket.join(connectionCode);
        socket.userId = userId;
        socket.roomCode = connectionCode;

        // Broadcast to others in the room
        socket.to(connectionCode).emit("user_joined", { userId });
        
        // Send current participant count
        const sockets = await io.in(connectionCode).fetchSockets();
        io.to(connectionCode).emit("participant_update", { 
          count: sockets.length,
          max: room.maxParticipants 
        });

      } catch (err) {
        console.error("Socket join error:", err);
      }
    });

    // Handle text messages
    socket.on("send_message", (data) => {
      if (socket.roomCode) {
        // Broadcast to everyone in the room EXCEPT the sender
        socket.to(socket.roomCode).emit("receive_message", {
          ...data,
          timestamp: new Date()
        });
      }
    });

    // Handle typing indicators
    socket.on("typing_start", ({ userId }) => {
      if (socket.roomCode) {
        socket.to(socket.roomCode).emit("user_typing", { userId });
      }
    });

    socket.on("typing_end", ({ userId }) => {
      if (socket.roomCode) {
        socket.to(socket.roomCode).emit("user_stopped_typing", { userId });
      }
    });

    // Handle file transfer notifications
    socket.on("file_shared", (fileData) => {
      if (socket.roomCode) {
        socket.to(socket.roomCode).emit("receive_file", {
          ...fileData,
          timestamp: new Date()
        });
      }
    });

    socket.on("disconnect", async () => {
      console.log(`Socket disconnected: ${socket.id}`);
      if (socket.roomCode) {
        socket.to(socket.roomCode).emit("user_left", { userId: socket.userId });
        
        try {
          const sockets = await io.in(socket.roomCode).fetchSockets();
          io.to(socket.roomCode).emit("participant_update", { 
            count: sockets.length
          });
        } catch(e) {
          console.error("Error updating participants on disconnect", e);
        }
      }
    });
  });

  return io;
}

export function getIO() {
  if (!io) {
    throw new Error("Socket.io not initialized!");
  }
  return io;
}
