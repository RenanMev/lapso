import { z } from "zod";

export const SUBSCRIPTION_STATUSES = ["none", "pending", "active", "past_due", "canceled"] as const;

export const subscriptionSchema = z.object({
  status: z.enum(SUBSCRIPTION_STATUSES),
  renews: z.boolean(),
  currentPeriodEnd: z.iso.datetime().nullable(),
});
export type Subscription = z.infer<typeof subscriptionSchema>;

export const checkoutResponseSchema = z.object({ url: z.url() });
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;
