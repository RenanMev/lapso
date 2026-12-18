import { changeSchema } from "@lapso/core";
import { z } from "zod";

export const MAX_CHANGES_PER_PUSH = 500;
export const MAX_CHANGES_PER_PULL = 500;

const seqSchema = z.number().int().nonnegative();

export const pushRequestSchema = z.object({
  changes: z.array(changeSchema).min(1).max(MAX_CHANGES_PER_PUSH),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export const rejectedChangeSchema = z.object({
  itemId: z.string(),
  field: z.string(),
  reason: z.enum(["immutable", "invalid_value"]),
});

export const pushResponseSchema = z.object({
  seq: seqSchema,
  rejected: z.array(rejectedChangeSchema),
});
export type PushResponse = z.infer<typeof pushResponseSchema>;

export const pullQuerySchema = z.object({
  since: z.coerce.number().int().nonnegative(),
  limit: z.coerce.number().int().min(1).max(MAX_CHANGES_PER_PULL).default(MAX_CHANGES_PER_PULL),
});
export type PullQuery = z.infer<typeof pullQuerySchema>;

export const syncedChangeSchema = changeSchema.extend({ seq: seqSchema });
export type SyncedChange = z.infer<typeof syncedChangeSchema>;

export const pullResponseSchema = z.object({
  changes: z.array(syncedChangeSchema),
  nextSeq: seqSchema,
  hasMore: z.boolean(),
});
export type PullResponse = z.infer<typeof pullResponseSchema>;

export const ticketResponseSchema = z.object({
  ticket: z.string().min(1),
  expiresAt: z.iso.datetime(),
});
export type TicketResponse = z.infer<typeof ticketResponseSchema>;

export const wsMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("changes"), seq: seqSchema }),
  z.object({ type: z.literal("ping") }),
]);
export type WsMessage = z.infer<typeof wsMessageSchema>;
