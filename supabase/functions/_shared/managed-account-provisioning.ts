import type {
  ManagedAccountInput,
  ManagedSectionAccess,
} from "./managed-account-handler.ts";

export async function provisionManagedAccount(
  input: ManagedAccountInput,
  ownerId: string,
  token: string,
  store: {
    createUser: (values: {
      email: string;
      password: string;
      email_confirm: boolean;
      ban_duration: string;
      app_metadata: { connectlabs_managed_created_by: string };
    }) => Promise<{ id: string }>;
    grant: (
      userId: string,
      buildingIds: string[],
      sections: ManagedSectionAccess,
      ownerToken: string,
    ) => Promise<void>;
    activate: (userId: string) => Promise<void>;
    remove: (userId: string) => Promise<void>;
  },
) {
  const user = await store.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    ban_duration: "876000h",
    app_metadata: { connectlabs_managed_created_by: ownerId },
  });
  try {
    await store.grant(user.id, input.buildingIds, input.sections, token);
    await store.activate(user.id);
    return { userId: user.id, email: input.email };
  } catch {
    await store.remove(user.id).catch(() => undefined);
    throw new Error("Account setup failed.");
  }
}
