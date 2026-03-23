const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files from current directory
app.use(express.static(path.join(__dirname)));

// Track rooms and their users
const rooms = {};

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  // Handle room creation / joining
  socket.on("join-room", (roomId) => {
    // Create room if it doesn't exist
    if (!rooms[roomId]) {
      rooms[roomId] = [];
    }

    const room = rooms[roomId];

    // Reject if room is full (max 2 users for simplicity)
    if (room.length >= 2) {
      socket.emit("room-full");
      return;
    }

    // Join the socket.io room
    socket.join(roomId);
    room.push(socket.id);
    socket.roomId = roomId;

    console.log(`User ${socket.id} joined room ${roomId}. Users in room: ${room.length}`);

    // Tell the joining user if there's already someone in the room
    if (room.length === 2) {
      // Notify the NEW user to initiate the call (they become the "caller")
      socket.emit("room-joined", { shouldInitiate: true, roomId });
      // Notify the EXISTING user that someone joined
      socket.to(roomId).emit("user-joined", socket.id);
    } else {
      // First user, just wait
      socket.emit("room-joined", { shouldInitiate: false, roomId });
    }
  });

  // WebRTC Signaling: forward offer to the other peer
  socket.on("offer", (data) => {
    socket.to(data.roomId).emit("offer", {
      offer: data.offer,
      from: socket.id,
    });
  });

  // WebRTC Signaling: forward answer to the other peer
  socket.on("answer", (data) => {
    socket.to(data.roomId).emit("answer", {
      answer: data.answer,
      from: socket.id,
    });
  });

  // WebRTC Signaling: forward ICE candidates
  socket.on("ice-candidate", (data) => {
    socket.to(data.roomId).emit("ice-candidate", {
      candidate: data.candidate,
      from: socket.id,
    });
  });

  // Handle disconnection
  socket.on("disconnect", () => {
    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      rooms[roomId] = rooms[roomId].filter((id) => id !== socket.id);
      if (rooms[roomId].length === 0) {
        delete rooms[roomId];
      }
      // Notify the other user in the room
      socket.to(roomId).emit("user-left");
      console.log(`User ${socket.id} left room ${roomId}`);
    }
    console.log("User disconnected:", socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🚀 Server running at http://localhost:${PORT}\n`);
});