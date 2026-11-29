import type { AnalyticsAccountInput } from "./analytics-account-handler.ts";

export async function provisionAnalyticsAccount(
  input: AnalyticsAccountInput,
  ownerId: string,
  token: string,
  store: {
    createUser: (values: {
      email: string;
      password: string;
      email_confirm: boolean;
      ban_duration: string;
      app_metadata: { connectlabs_analytics_created_by: string };
    }) => Promise<{ id: string }>;
    grant: (
      userId: string,
      buildingIds: string[],
      ownerToken: string,
    ) => Promise<void>;
    activate: (userId: string) => Promise<void>;
    remove: (userId: string) => Promise<void>;
  },
) {
  // Auth rejects an existing email. Never repurpose an existing identity.
  const user = await store.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    ban_duration: "876000h",
    app_metadata: { connectlabs_analytics_created_by: ownerId },
  });
  try {
    await store.grant(user.id, input.buildingIds, token);
    await store.activate(user.id);
    return { userId: user.id, email: input.email };
  } catch {
    // Only this freshly created, initially banned identity may be removed.
    // Trusted metadata also limits it to Analytics if cleanup is unavailable.
    await store.remove(user.id).catch(() => undefined);
    throw new Error("Account setup failed.");
  }
}
