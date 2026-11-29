import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { createManagedAccountHandler } from "../_shared/managed-account-handler.ts";
import { provisionManagedAccount } from "../_shared/managed-account-provisioning.ts";
import {
  AccountAuthorizationError,
  requireAccountSession,
} from "../_shared/account-session.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const admin = createClient(
  supabaseUrl,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const caller = (token: string) =>
  createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY") || "", {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

Deno.serve(
  createManagedAccountHandler({
    allowedOrigins: [
      "https://connectlabs.navme.space",
      "http://127.0.0.1:5173",
      "http://localhost:5173",
      "https://127.0.0.1:5173",
      "https://localhost:5173",
      ...(Deno.env.get("ALLOWED_ORIGINS") || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    ],
    authorize: async (token, buildingIds) => {
      const { data, error } = await admin.auth.getUser(token);
      const ownerId = requireAccountSession(data.user, error);
      const owner = caller(token);
      const access = await owner.rpc("spatial_workspace_access");
      if (
        access.error ||
        typeof access.data?.analytics_only !== "boolean" ||
        typeof access.data?.managed_user !== "boolean"
      )
        throw new AccountAuthorizationError(
          503,
          "Your workspace access could not be verified right now. Please retry.",
          "authorization_unavailable",
        );
      if (
        access.data?.analytics_only !== false ||
        access.data?.managed_user !== false
      )
        return null;
      const result = await owner
        .from("spatial_buildings")
        .select("id")
        .in("id", buildingIds)
        .eq("owner_id", ownerId);
      if (result.error || !result.data)
        throw new AccountAuthorizationError(
          503,
          "Property access could not be checked right now. Please retry.",
          "authorization_unavailable",
        );
      if (result.data.length !== buildingIds.length) return null;
      return ownerId;
    },
    create: (input, ownerId, token) =>
      provisionManagedAccount(input, ownerId, token, {
        createUser: async (values) => {
          const result = await admin.auth.admin.createUser(values);
          if (result.error || !result.data.user)
            throw new Error("Account creation failed.");
          return { id: result.data.user.id };
        },
        grant: async (userId, buildingIds, sections, ownerToken) => {
          const result = await caller(ownerToken).rpc(
            "spatial_save_user_access",
            {
              p_user_id: userId,
              p_building_ids: buildingIds,
              p_sections: sections,
            },
          );
          if (result.error) throw new Error("Access setup failed.");
        },
        activate: async (userId) => {
          const result = await admin.auth.admin.updateUserById(userId, {
            ban_duration: "none",
          });
          if (result.error) throw new Error("Account activation failed.");
        },
        remove: async (userId) => {
          const result = await admin.auth.admin.deleteUser(userId);
          if (result.error) throw new Error("Account cleanup failed.");
        },
      }),
  }),
);
