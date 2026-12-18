import { classifyRequestSchema as coreClassifyRequestSchema } from "@lapso/core";
import { z } from "zod";
import { errorSchema } from "./errors";

export { classifyResponseSchema } from "@lapso/core";

export const MAX_CLASSIFY_CHARS = 2000;
export const MAX_CHAT_TURNS = 20;
export const MAX_CHAT_CHARS = 8000;

export const classifyRequestSchema = coreClassifyRequestSchema.extend({
  text: z.string().min(1).max(MAX_CLASSIFY_CHARS),
});
export type LapsoClassifyRequest = z.infer<typeof classifyRequestSchema>;

export const chatTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  text: z.string().min(1),
});

export const chatRequestSchema = z.object({
  turns: z
    .array(chatTurnSchema)
    .min(1)
    .max(MAX_CHAT_TURNS)
    .refine((turns) => turns.reduce((sum, turn) => sum + turn.text.length, 0) <= MAX_CHAT_CHARS),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

export const chatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), error: errorSchema }),
]);
export type ChatEvent = z.infer<typeof chatEventSchema>;

export const aiUsageSchema = z.object({
  used: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
  resetsAt: z.iso.datetime(),
});
export type AiUsage = z.infer<typeof aiUsageSchema>;
