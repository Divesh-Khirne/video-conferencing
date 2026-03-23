// ============================================================
//  VideoLink – script.js
//  WebRTC peer-to-peer video call via Socket.io signalling
// ============================================================

const socket = io();

// ── DOM refs ──────────────────────────────────────────────
const lobbyScreen    = document.getElementById("lobby");
const waitingScreen  = document.getElementById("waiting");
const callScreen     = document.getElementById("call-screen");

const createRoomBtn  = document.getElementById("create-room-btn");
const joinRoomBtn    = document.getElementById("join-room-btn");
const roomIdInput    = document.getElementById("room-id-input");
const joinError      = document.getElementById("join-error");

const displayRoomId  = document.getElementById("display-room-id");
const copyBtn        = document.getElementById("copy-btn");
const leaveWaitingBtn= document.getElementById("leave-waiting-btn");

const localVideo     = document.getElementById("local-video");
const remoteVideo    = document.getElementById("remote-video");
const localPlaceholder  = document.getElementById("local-placeholder");
const remotePlaceholder = document.getElementById("remote-placeholder");

const muteBtn        = document.getElementById("mute-btn");
const cameraBtn      = document.getElementById("camera-btn");
const endCallBtn     = document.getElementById("end-call-btn");
const callRoomId     = document.getElementById("call-room-id");
const connStatus     = document.getElementById("connection-status");

// ── State ─────────────────────────────────────────────────
let localStream    = null;
let peerConnection = null;
let currentRoomId  = null;
let isMuted        = false;
let isCameraOff    = false;

// ── ICE / STUN servers ────────────────────────────────────
const iceConfig = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

// ── Helpers ───────────────────────────────────────────────
function generateRoomId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 8 }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join("");
}

function showScreen(screen) {
  [lobbyScreen, waitingScreen, callScreen].forEach((s) =>
    s.classList.remove("active")
  );
  screen.classList.add("active");
}

function setStatus(text, type) {
  connStatus.textContent = text;
  connStatus.className = `status ${type}`;
}

// ── Get user media ────────────────────────────────────────
async function getLocalStream() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true,
    });
    localVideo.srcObject = localStream;
    localPlaceholder.classList.remove("show");
    return true;
  } catch (err) {
    console.error("Media error:", err);
    // Try audio only if video fails
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localPlaceholder.classList.add("show");
      isCameraOff = true;
      updateCameraBtn();
      return true;
    } catch (e) {
      alert("Could not access camera/microphone. Please allow permissions and try again.");
      return false;
    }
  }
}

// ── Create RTCPeerConnection ──────────────────────────────
function createPeerConnection() {
  peerConnection = new RTCPeerConnection(iceConfig);

  // Add local tracks to the connection
  if (localStream) {
    localStream.getTracks().forEach((track) => {
      peerConnection.addTrack(track, localStream);
    });
  }

  // When we receive a remote track, show it
  peerConnection.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
    remotePlaceholder.classList.remove("show");
    setStatus("Connected", "connected");
  };

  // Send ICE candidates to the other peer via socket
  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit("ice-candidate", {
        roomId: currentRoomId,
        candidate: event.candidate,
      });
    }
  };

  peerConnection.oniceconnectionstatechange = () => {
    const state = peerConnection.iceConnectionState;
    console.log("ICE state:", state);
    if (state === "connected" || state === "completed") {
      setStatus("Connected", "connected");
    } else if (state === "disconnected" || state === "failed") {
      setStatus("Disconnected", "disconnected");
    }
  };

  return peerConnection;
}

// ── Initiate call (caller side) ───────────────────────────
async function initiateCall() {
  createPeerConnection();
  try {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    socket.emit("offer", { roomId: currentRoomId, offer });
    console.log("Offer sent");
  } catch (err) {
    console.error("Error creating offer:", err);
  }
}

// ── Lobby: Create room ────────────────────────────────────
createRoomBtn.addEventListener("click", async () => {
  const ok = await getLocalStream();
  if (!ok) return;

  currentRoomId = generateRoomId();
  displayRoomId.textContent = currentRoomId;

  socket.emit("join-room", currentRoomId);
  showScreen(waitingScreen);
});

// ── Lobby: Join room ──────────────────────────────────────
joinRoomBtn.addEventListener("click", async () => {
  const id = roomIdInput.value.trim().toUpperCase();
  if (!id) {
    joinError.textContent = "Please enter a Room ID.";
    return;
  }
  joinError.textContent = "";

  const ok = await getLocalStream();
  if (!ok) return;

  currentRoomId = id;
  socket.emit("join-room", id);
});

roomIdInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") joinRoomBtn.click();
});

// ── Waiting: copy room ID ─────────────────────────────────
copyBtn.addEventListener("click", () => {
  navigator.clipboard.writeText(currentRoomId).then(() => {
    copyBtn.textContent = "✓ Copied!";
    setTimeout(() => (copyBtn.textContent = "⎘ Copy"), 2000);
  });
});

// ── Waiting: cancel ───────────────────────────────────────
leaveWaitingBtn.addEventListener("click", () => {
  stopLocalStream();
  showScreen(lobbyScreen);
  currentRoomId = null;
});

// ── Socket events ─────────────────────────────────────────

// We successfully joined a room
socket.on("room-joined", async ({ shouldInitiate, roomId }) => {
  currentRoomId = roomId;
  callRoomId.textContent = roomId;
  remotePlaceholder.classList.add("show");
  setStatus("Connecting…", "connecting");
  showScreen(callScreen);

  if (shouldInitiate) {
    // We are the second person — initiate the WebRTC offer
    await initiateCall();
  }
  // If first person, we wait for the other side to send an offer
});

// Someone else joined our room (we're the first user)
socket.on("user-joined", async () => {
  console.log("Another user joined – waiting for their offer");
  // The joiner will send the offer, we just ensure the PC is ready
  if (!peerConnection) {
    createPeerConnection();
  }
  callRoomId.textContent = currentRoomId;
  showScreen(callScreen);
  setStatus("Connecting…", "connecting");
});

// Room is full
socket.on("room-full", () => {
  joinError.textContent = "Room is full (max 2 users). Try a different ID.";
  stopLocalStream();
});

// Received an offer (we're the first user, answering)
socket.on("offer", async ({ offer }) => {
  if (!peerConnection) createPeerConnection();

  try {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit("answer", { roomId: currentRoomId, answer });
    console.log("Answer sent");
  } catch (err) {
    console.error("Error handling offer:", err);
  }
});

// Received an answer (we sent the offer, now complete the handshake)
socket.on("answer", async ({ answer }) => {
  try {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
    console.log("Answer received, connection completing");
  } catch (err) {
    console.error("Error handling answer:", err);
  }
});

// Received an ICE candidate from the other peer
socket.on("ice-candidate", async ({ candidate }) => {
  try {
    if (peerConnection && candidate) {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  } catch (err) {
    console.error("Error adding ICE candidate:", err);
  }
});

// The other user left the call
socket.on("user-left", () => {
  remoteVideo.srcObject = null;
  remotePlaceholder.classList.add("show");
  setStatus("Disconnected", "disconnected");
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  alert("The other person has left the call.");
});

// ── Call controls ─────────────────────────────────────────

// Mute / unmute audio
muteBtn.addEventListener("click", () => {
  if (!localStream) return;
  isMuted = !isMuted;
  localStream.getAudioTracks().forEach((track) => {
    track.enabled = !isMuted;
  });
  muteBtn.querySelector(".icon").textContent = isMuted ? "🔇" : "🎙️";
  muteBtn.querySelector(".label").textContent = isMuted ? "Unmute" : "Mute";
  muteBtn.classList.toggle("active", isMuted);
});

// Camera on / off
cameraBtn.addEventListener("click", () => {
  if (!localStream) return;
  isCameraOff = !isCameraOff;
  localStream.getVideoTracks().forEach((track) => {
    track.enabled = !isCameraOff;
  });
  updateCameraBtn();
});

function updateCameraBtn() {
  cameraBtn.querySelector(".icon").textContent = isCameraOff ? "🚫" : "📷";
  cameraBtn.querySelector(".label").textContent = isCameraOff ? "Start Cam" : "Camera";
  cameraBtn.classList.toggle("active", isCameraOff);
  localPlaceholder.classList.toggle("show", isCameraOff);
}

// End call
endCallBtn.addEventListener("click", () => {
  hangUp();
});

function hangUp() {
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  stopLocalStream();
  remoteVideo.srcObject = null;
  currentRoomId = null;
  isMuted = false;
  isCameraOff = false;
  // Reset button states
  muteBtn.querySelector(".icon").textContent = "🎙️";
  muteBtn.querySelector(".label").textContent = "Mute";
  muteBtn.classList.remove("active");
  cameraBtn.querySelector(".icon").textContent = "📷";
  cameraBtn.querySelector(".label").textContent = "Camera";
  cameraBtn.classList.remove("active");
  localPlaceholder.classList.remove("show");
  remotePlaceholder.classList.add("show");

  showScreen(lobbyScreen);
}

function stopLocalStream() {
  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
    localVideo.srcObject = null;
  }
}