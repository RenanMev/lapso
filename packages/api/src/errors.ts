import { z } from "zod";

export const ERROR_CODES = [
  "invalid_request",
  "unauthorized",
  "forbidden",
  "not_found",
  "email_not_verified",
  "subscription_required",
  "sync_required",
  "too_many_requests",
  "quota_exhausted",
  "payload_too_large",
  "idempotency_key_required",
  "idempotency_mismatch",
  "request_in_progress",
  "ai_unavailable",
  "internal",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const errorSchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
});

export const errorBodySchema = z.object({ error: errorSchema });
export type ErrorBody = z.infer<typeof errorBodySchema>;

export const IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";
export const DEVICE_HEADER = "X-Lapso-Device";

export const idempotencyKeySchema = z.uuid();
