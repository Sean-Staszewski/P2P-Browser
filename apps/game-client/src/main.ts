import { GamePeerClient } from "./webrtcPeer";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) {
  throw new Error("app root missing");
}

app.innerHTML = `
  <main style="font-family: sans-serif; max-width: 800px; margin: 2rem auto; padding: 1rem;">
    <h1>WebRTC Multiplayer Backbone</h1>
    <p>Prototype client for signaling + dual DataChannel setup.</p>
    <button id="connect">Connect</button>
    <pre id="log" style="background: #111; color: #f2f2f2; padding: 1rem;"></pre>
  </main>
`;

const roomId = "dev-room";
const hostPeerId = "host-peer";
const logEl = document.getElementById("log")!;
const signalingUrl = "ws://localhost:8787";

function log(msg: string): void {
  logEl.textContent += `${msg}\n`;
}

const connectBtn = document.getElementById("connect") as HTMLButtonElement | null;

let client: GamePeerClient | undefined;

connectBtn?.addEventListener("click", () => {
  if (client) {
    return;
  }

  const peerId = `peer-${crypto.randomUUID().slice(0, 8)}`;
  if (connectBtn) {
    connectBtn.disabled = true;
  }

  client = new GamePeerClient({
    peerId,
    roomId,
    hostPeerId,
    signalingUrl,
    onSignalOpen: () => {
      log(`connected as ${peerId} in ${roomId}`);
    },
    onSignalError: () => {
      client = undefined;
      if (connectBtn) {
        connectBtn.disabled = false;
      }
    },
    onSignalClosed: () => {
      client = undefined;
      if (connectBtn) {
        connectBtn.disabled = false;
      }
    },
    onPeerJoined: (joinedPeerId) => {
      log(`peer joined: ${joinedPeerId}`);
    },
    onPeerLeft: (leftPeerId) => {
      log(`peer left: ${leftPeerId}`);
    }
  });

  log(`connecting as ${peerId} to ${signalingUrl} ...`);
  client.connect();
});
