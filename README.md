# WebRTC Multiplayer Backbone

TypeScript monorepo for a WebRTC-first P2P multiplayer networking backbone.

## Packages

- `apps/signaling-server`: WebSocket signaling service for lobbies, SDP, ICE, and heartbeats.
- `apps/game-client`: Vite browser client with WebRTC peer and dual data channels.
- `packages/shared-protocol`: Shared versioned message schemas with runtime validation.

## Quick Start

1. Install dependencies:
   - `npm install`
2. Run signaling server:
   - `npm run dev`
3. Run game client in another terminal:
   - `npm run dev:client`

## Prototype Scope

- Host-hub P2P topology (room owner as host)
- Reliable + unreliable data channels
- Reconnect and host migration placeholders
- Session/lobby lifecycle over WebSocket signaling
