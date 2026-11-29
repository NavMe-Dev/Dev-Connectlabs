import { client } from "./client";
import { AccountSessionError } from "./account-session";

export const userSections = [
  {
    key: "analytics",
    label: "Analytics",
    description: "Property, visitor and enquiry analytics.",
    manage: false,
  },
  {
    key: "spaces",
    label: "Spaces",
    description: "Space details, availability and existing record editing.",
    manage: true,
  },
  {
    key: "companies",
    label: "Companies",
    description: "Company records, including private contact details.",
    manage: true,
  },
  {
    key: "equipment",
    label: "Equipment",
    description: "Equipment inventory and existing record editing.",
    manage: true,
  },
  {
    key: "enquiries",
    label: "Enquiries",
    description:
      "Enquiry contacts and messages; manage access allows status updates.",
    manage: true,
  },
] as const;
export type UserSection = (typeof userSections)[number]["key"];
export type SectionAccess = "none" | "view" | "manage";
export type UserSectionAccess = Record<UserSection, SectionAccess>;
export type ManagedUser = {
  id: string;
  email: string;
  created_at: string;
  building_ids: string[];
  sections: UserSectionAccess;
  disabled: boolean;
};
export const analyticsUserAccess = (): UserSectionAccess => ({
  analytics: "view",
  spaces: "none",
  companies: "none",
  equipment: "none",
  enquiries: "none",
});

export function parseSectionAccess(value: unknown): UserSectionAccess {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("User permissions could not be verified.");
  const values = value as Record<string, unknown>;
  return Object.fromEntries(
    userSections.map(({ key, manage }) => {
      const permission = values[key] ?? "none";
      if (
        permission !== "none" &&
        permission !== "view" &&
        !(permission === "manage" && manage)
      )
        throw new Error("User permissions could not be verified.");
      return [key, permission];
    }),
  ) as UserSectionAccess;
}

export async function loadManagedUsers(): Promise<ManagedUser[]> {
  const { data, error } = await client().rpc(
    "spatial_list_managed_users",
    {},
    { get: true },
  );
  if (error) throw error;
  if (!Array.isArray(data))
    throw new Error("The user list could not be verified.");
  return data.map((value: ManagedUser) => {
    if (
      !value ||
      typeof value.id !== "string" ||
      typeof value.email !== "string" ||
      typeof value.created_at !== "string" ||
      typeof value.disabled !== "boolean" ||
      !Array.isArray(value.building_ids) ||
      value.building_ids.some((id) => typeof id !== "string")
    )
      throw new Error("The user list could not be verified.");
    return {
      id: value.id,
      email: value.email,
      created_at: value.created_at,
      disabled: value.disabled,
      building_ids: value.building_ids,
      sections: parseSectionAccess(value.sections),
    };
  });
}

export async function saveUserAccess(
  userId: string,
  buildingIds: string[],
  sections: UserSectionAccess,
): Promise<void> {
  const { error } = await client().rpc("spatial_save_user_access", {
    p_user_id: userId,
    p_building_ids: buildingIds,
    p_sections: sections,
  });
  if (error) throw error;
}

export async function revokeUserAccess(userId: string): Promise<void> {
  const { error } = await client().rpc("spatial_revoke_user_access", {
    p_user_id: userId,
  });
  if (error) throw error;
}

export async function createManagedUser(input: {
  email: string;
  password: string;
  buildingIds: string[];
  sections: UserSectionAccess;
}): Promise<{ userId: string; email: string }> {
  const {
    data: { session },
    error,
  } = await client().auth.getSession();
  if (error || !session) throw new AccountSessionError();
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-managed-user`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify(input),
    },
  );
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && body.code === "reauthentication_required")
    throw new AccountSessionError();
  if (!response.ok)
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "The user could not be created. Please retry.",
    );
  if (typeof body.userId !== "string" || typeof body.email !== "string")
    throw new Error(
      "User creation could not be confirmed. Refresh the user list before retrying.",
    );
  return { userId: body.userId, email: body.email };
}
