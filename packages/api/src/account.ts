import { z } from "zod";
import { aiUsageSchema } from "./ai";
import { subscriptionSchema } from "./subscription";

export const accountSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  emailVerified: z.boolean(),
});
export type Account = z.infer<typeof accountSchema>;

export const meResponseSchema = z.object({
  account: accountSchema,
  subscription: subscriptionSchema,
  aiUsage: aiUsageSchema,
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const deleteMeRequestSchema = z.object({ password: z.string().min(1) });
export type DeleteMeRequest = z.infer<typeof deleteMeRequestSchema>;

export const registerDeviceRequestSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(60),
});
export type RegisterDeviceRequest = z.infer<typeof registerDeviceRequestSchema>;

export const deviceSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  lastSeen: z.iso.datetime(),
  current: z.boolean(),
});
export type Device = z.infer<typeof deviceSchema>;

export const devicesResponseSchema = z.object({ devices: z.array(deviceSchema) });
export type DevicesResponse = z.infer<typeof devicesResponseSchema>;
