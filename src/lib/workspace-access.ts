import { client } from "./client";
import { managedSections, type ManagedPermissions } from "./managed-workspace";

export type WorkspaceAccess = {
  analytics_only: boolean;
  managed_user: boolean;
  sections: ManagedPermissions;
};

export function parseWorkspaceAccess(data: unknown): WorkspaceAccess {
  const value = data as Partial<WorkspaceAccess> | null;
  if (
    !value ||
    typeof value.analytics_only !== "boolean" ||
    (value.managed_user !== undefined &&
      typeof value.managed_user !== "boolean")
  ) {
    throw new Error(
      "Your workspace access could not be verified. Retry or sign in again.",
    );
  }
  const managed = value.managed_user === true;
  const sections = Object.fromEntries(
    ["analytics", ...managedSections].map((key) => {
      const permission = value.sections?.[key as keyof ManagedPermissions];
      if (
        managed &&
        (!["none", "view", "manage"].includes(String(permission)) ||
          (key === "analytics" && permission === "manage"))
      ) {
        throw new Error(
          "Your workspace access could not be verified. Retry or sign in again.",
        );
      }
      return [
        key,
        managed
          ? permission
          : key === "analytics"
            ? "view"
            : value.analytics_only
              ? "none"
              : "manage",
      ];
    }),
  ) as ManagedPermissions;
  return {
    analytics_only: value.analytics_only,
    managed_user: managed,
    sections,
  };
}

export function firstWorkspacePath(access: WorkspaceAccess): string {
  if (access.sections.analytics !== "none") return "/analytics";
  const section = managedSections.find(
    (key) => access.sections[key] !== "none",
  );
  return section ? `/sections?section=${section}` : "/sections";
}

export async function loadWorkspaceAccess(): Promise<WorkspaceAccess> {
  const { data, error } = await client().rpc("spatial_workspace_access");
  if (error) throw error;
  return parseWorkspaceAccess(data);
}
