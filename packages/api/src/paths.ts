export const API_PATHS = {
  me: "/v1/me",
  devices: "/v1/devices",
  syncChanges: "/v1/sync/changes",
  syncTicket: "/v1/sync/ticket",
  syncSocket: "/v1/sync/ws",
  aiClassify: "/v1/ai/classify",
  aiChat: "/v1/ai/chat",
  aiUsage: "/v1/ai/usage",
  subscription: "/v1/subscription",
  subscriptionCheckout: "/v1/subscription/checkout",
  subscriptionCancel: "/v1/subscription/cancel",
} as const;
