// What each plan really gets, as enforced by getTierConfig() in src/billing/subscriptionManager.js.
// Every number shown on the public pages comes from here; test/webPlanLimits.test.js fails if the two drift apart.
export const PLAN_LIMITS = {
  free: { queue: 15, playlist: 5, kbps: 64, songMinutes: 10 },
  supporter: { queue: 100, playlist: 25, kbps: 96 }
};
