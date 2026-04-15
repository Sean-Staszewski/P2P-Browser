import { z } from "zod";

export const PROTOCOL_VERSION = 1;

export const MessageEnvelope = z.object({
  version: z.literal(PROTOCOL_VERSION),
  type: z.string(),
  roomId: z.string().min(1),
  fromPeerId: z.string().min(1),
  toPeerId: z.string().optional(),
  payload: z.unknown()
});

export type MessageEnvelope = z.infer<typeof MessageEnvelope>;

export const SignalOfferPayload = z.object({
  sdp: z.string().min(1)
});

export const SignalAnswerPayload = z.object({
  sdp: z.string().min(1)
});

export const IceCandidatePayload = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().nullable().optional()
});

export function parseEnvelope(input: unknown): MessageEnvelope {
  return MessageEnvelope.parse(input);
}
