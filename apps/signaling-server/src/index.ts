import { WebSocketServer, WebSocket } from "ws";
import { parseEnvelope, PROTOCOL_VERSION } from "@p2p/shared-protocol";

type Peer = {
  id: string;
  socket: WebSocket;
  roomId: string;
  lastHeartbeatAt: number;
};

const wss = new WebSocketServer({ port: 8787 });
const rooms = new Map<string, Map<string, Peer>>();

function sendJSON(socket: WebSocket, payload: unknown): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcastRoom(roomId: string, payload: unknown, exceptPeerId?: string): void {
  const room = rooms.get(roomId);
  if (!room) return;

  for (const [peerId, peer] of room.entries()) {
    if (exceptPeerId && peerId === exceptPeerId) continue;
    sendJSON(peer.socket, payload);
  }
}

function upsertPeer(roomId: string, peerId: string, socket: WebSocket): Peer {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, new Map());
  }
  const room = rooms.get(roomId)!;
  const peer: Peer = { id: peerId, socket, roomId, lastHeartbeatAt: Date.now() };
  room.set(peerId, peer);
  return peer;
}

function removePeer(peer?: Peer): void {
  if (!peer) return;
  const room = rooms.get(peer.roomId);
  if (!room) return;
  room.delete(peer.id);

  broadcastRoom(peer.roomId, {
    version: PROTOCOL_VERSION,
    type: "peer-left",
    roomId: peer.roomId,
    fromPeerId: "server",
    payload: { peerId: peer.id }
  });

  if (room.size === 0) {
    rooms.delete(peer.roomId);
  }
}

wss.on("connection", (socket) => {
  let currentPeer: Peer | undefined;

  sendJSON(socket, {
    version: PROTOCOL_VERSION,
    type: "hello",
    roomId: "",
    fromPeerId: "server",
    payload: { message: "connected" }
  });

  socket.on("message", (raw) => {
    try {
      const json = JSON.parse(raw.toString("utf8"));
      const envelope = parseEnvelope(json);

      if (envelope.type === "join") {
        currentPeer = upsertPeer(envelope.roomId, envelope.fromPeerId, socket);
        const peerIds = Array.from(rooms.get(envelope.roomId)?.keys() ?? []);

        sendJSON(socket, {
          version: PROTOCOL_VERSION,
          type: "joined",
          roomId: envelope.roomId,
          fromPeerId: "server",
          payload: { peerIds }
        });

        broadcastRoom(
          envelope.roomId,
          {
            version: PROTOCOL_VERSION,
            type: "peer-joined",
            roomId: envelope.roomId,
            fromPeerId: "server",
            payload: { peerId: envelope.fromPeerId }
          },
          envelope.fromPeerId
        );
        return;
      }

      if (envelope.type === "heartbeat") {
        if (currentPeer) currentPeer.lastHeartbeatAt = Date.now();
        return;
      }

      if (envelope.toPeerId) {
        const target = rooms.get(envelope.roomId)?.get(envelope.toPeerId);
        if (target) {
          sendJSON(target.socket, envelope);
        }
      } else {
        broadcastRoom(envelope.roomId, envelope, envelope.fromPeerId);
      }
    } catch {
      sendJSON(socket, {
        version: PROTOCOL_VERSION,
        type: "error",
        roomId: "",
        fromPeerId: "server",
        payload: { message: "invalid-message" }
      });
    }
  });

  socket.on("close", () => {
    removePeer(currentPeer);
  });
});

setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const peer of room.values()) {
      if (now - peer.lastHeartbeatAt > 20000) {
        peer.socket.terminate();
      }
    }
  }
}, 5000);

console.log("Signaling server listening on ws://localhost:8787");
