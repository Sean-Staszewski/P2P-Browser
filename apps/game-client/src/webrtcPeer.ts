import { PROTOCOL_VERSION } from "@p2p/shared-protocol";

type ChannelKind = "reliable" | "realtime";

export type GamePeerOptions = {
  peerId: string;
  roomId: string;
  signalingUrl: string;
  hostPeerId: string;
  onDiagnostic?: (message: string) => void;
  onSignalOpen?: () => void;
  onSignalError?: () => void;
  onSignalClosed?: () => void;
  onSignalMessage?: (type: string) => void;
  onSignalParseError?: () => void;
  onJoinAckTimeout?: () => void;
  onPeerJoined?: (peerId: string) => void;
  onPeerLeft?: (peerId: string) => void;
};

export class GamePeerClient {
  private readonly opts: GamePeerOptions;
  private signaling?: WebSocket;
  private pc?: RTCPeerConnection;
  private reliable?: RTCDataChannel;
  private realtime?: RTCDataChannel;
  private didReportSignalOpen = false;
  private joinAckReceived = false;
  private joinAckTimeoutId?: ReturnType<typeof setTimeout>;

  private emitDiagnostic(message: string): void {
    this.opts.onDiagnostic?.(message);
  }

  constructor(opts: GamePeerOptions) {
    this.opts = opts;
  }

  connect(): void {
    this.didReportSignalOpen = false;
    this.joinAckReceived = false;
    this.signaling = new WebSocket(this.opts.signalingUrl);
    this.emitDiagnostic(`ws create -> ${this.opts.signalingUrl}`);
    const socket = this.signaling;

    const reportSignalOpen = () => {
      if (this.didReportSignalOpen) return;
      this.didReportSignalOpen = true;
      this.opts.onSignalOpen?.();
    };

    this.signaling.addEventListener("open", () => {
      this.emitDiagnostic("ws open");
      reportSignalOpen();
      this.sendSignal({
        version: PROTOCOL_VERSION,
        type: "join",
        roomId: this.opts.roomId,
        fromPeerId: this.opts.peerId,
        payload: { hostPeerId: this.opts.hostPeerId }
      });
      this.emitDiagnostic("join sent");
      this.joinAckTimeoutId = setTimeout(() => {
        if (!this.joinAckReceived) {
          this.emitDiagnostic("join ack timeout");
          this.opts.onJoinAckTimeout?.();
        }
      }, 3000);
      setInterval(() => this.heartbeat(), 5000);
    });

    queueMicrotask(() => {
      if (socket.readyState === WebSocket.OPEN) {
        reportSignalOpen();
      }
    });

    this.signaling.addEventListener("error", () => {
      this.emitDiagnostic("ws error");
      this.opts.onSignalError?.();
    });

    this.signaling.addEventListener("close", () => {
      this.emitDiagnostic("ws close");
      if (this.joinAckTimeoutId) {
        clearTimeout(this.joinAckTimeoutId);
        this.joinAckTimeoutId = undefined;
      }
      this.opts.onSignalClosed?.();
    });

    this.signaling.addEventListener("message", (event) => {
      void this.handleSignalEvent(event.data, reportSignalOpen);
    });
  }

  private async handleSignalEvent(data: unknown, reportSignalOpen: () => void): Promise<void> {
    try {
      reportSignalOpen();
      const msg = await this.parseSignalMessage(data);
      if (!msg) {
        this.emitDiagnostic("signal parse failed");
        this.opts.onSignalParseError?.();
        return;
      }

      const type = typeof msg.type === "string" ? msg.type : "unknown";
      this.emitDiagnostic(`signal type: ${type}`);
      if (type !== "unknown") {
        this.opts.onSignalMessage?.(type);
      }

      switch (type) {
        case "joined": {
          this.joinAckReceived = true;
          if (this.joinAckTimeoutId) {
            clearTimeout(this.joinAckTimeoutId);
            this.joinAckTimeoutId = undefined;
          }
          break;
        }
        case "offer": {
          if (msg.toPeerId !== this.opts.peerId) break;
          await this.ensurePeerConnection();
          await this.pc!.setRemoteDescription({ type: "offer", sdp: msg.payload?.sdp });
          const answer = await this.pc!.createAnswer();
          await this.pc!.setLocalDescription(answer);
          this.sendSignal({
            version: PROTOCOL_VERSION,
            type: "answer",
            roomId: this.opts.roomId,
            fromPeerId: this.opts.peerId,
            toPeerId: msg.fromPeerId,
            payload: { sdp: answer.sdp }
          });
          break;
        }
        case "answer": {
          if (msg.toPeerId !== this.opts.peerId || !this.pc) break;
          await this.pc.setRemoteDescription({ type: "answer", sdp: msg.payload?.sdp });
          break;
        }
        case "ice-candidate": {
          if (msg.toPeerId !== this.opts.peerId || !this.pc) break;
          await this.pc.addIceCandidate(msg.payload);
          break;
        }
        case "peer-joined": {
          const joinedPeerId = msg.payload?.peerId;
          if (typeof joinedPeerId === "string") {
            this.opts.onPeerJoined?.(joinedPeerId);
          } else {
            this.emitDiagnostic("peer-joined missing payload.peerId");
          }
          break;
        }
        case "peer-left": {
          const leftPeerId = msg.payload?.peerId;
          if (typeof leftPeerId === "string") {
            this.opts.onPeerLeft?.(leftPeerId);
          } else {
            this.emitDiagnostic("peer-left missing payload.peerId");
          }
          break;
        }
        default:
          break;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.emitDiagnostic(`signal handler error: ${message}`);
    }
  }

  getSignalingReadyState(): number | undefined {
    return this.signaling?.readyState;
  }

  private async parseSignalMessage(data: unknown): Promise<any | null> {
    try {
      if (typeof data === "string") {
        return JSON.parse(data);
      }

      if (data instanceof Blob) {
        return JSON.parse(await data.text());
      }

      if (data instanceof ArrayBuffer) {
        return JSON.parse(new TextDecoder().decode(data));
      }

      if (ArrayBuffer.isView(data)) {
        return JSON.parse(new TextDecoder().decode(data));
      }

      return JSON.parse(String(data));
    } catch {
      return null;
    }
  }

  async becomeOfferer(targetPeerId: string): Promise<void> {
    await this.ensurePeerConnection();
    const offer = await this.pc!.createOffer();
    await this.pc!.setLocalDescription(offer);

    this.sendSignal({
      version: PROTOCOL_VERSION,
      type: "offer",
      roomId: this.opts.roomId,
      fromPeerId: this.opts.peerId,
      toPeerId: targetPeerId,
      payload: { sdp: offer.sdp }
    });
  }

  sendGameUpdate(data: unknown): void {
    this.sendChannel("realtime", {
      type: "game-update",
      ts: Date.now(),
      data
    });
  }

  sendControl(data: unknown): void {
    this.sendChannel("reliable", {
      type: "control",
      ts: Date.now(),
      data
    });
  }

  private async ensurePeerConnection(): Promise<void> {
    if (this.pc) return;

    this.pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
    });

    this.reliable = this.pc.createDataChannel("reliable", {
      ordered: true
    });

    this.realtime = this.pc.createDataChannel("realtime", {
      ordered: false,
      maxRetransmits: 0
    });

    this.pc.onicecandidate = (event) => {
      if (!event.candidate) return;
      this.sendSignal({
        version: PROTOCOL_VERSION,
        type: "ice-candidate",
        roomId: this.opts.roomId,
        fromPeerId: this.opts.peerId,
        toPeerId: this.opts.hostPeerId,
        payload: event.candidate
      });
    };

    this.pc.ondatachannel = (event) => {
      event.channel.onmessage = (message) => {
        console.log("incoming", event.channel.label, message.data);
      };
    };
  }

  private sendChannel(kind: ChannelKind, payload: unknown): void {
    const channel = kind === "reliable" ? this.reliable : this.realtime;
    if (!channel || channel.readyState !== "open") return;

    if (kind === "realtime" && channel.bufferedAmount > 256 * 1024) {
      return;
    }

    channel.send(JSON.stringify(payload));
  }

  private heartbeat(): void {
    this.sendSignal({
      version: PROTOCOL_VERSION,
      type: "heartbeat",
      roomId: this.opts.roomId,
      fromPeerId: this.opts.peerId,
      payload: {}
    });
  }

  private sendSignal(payload: unknown): void {
    if (!this.signaling || this.signaling.readyState !== WebSocket.OPEN) return;
    this.signaling.send(JSON.stringify(payload));
  }
}
