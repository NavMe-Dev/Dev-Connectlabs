import { createClient } from "@supabase/supabase-js";
import { publicationFetch } from "./publication-sync";
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configured = Boolean(url && key);
export const db = configured
  ? createClient(url, key, { global: { fetch: publicationFetch } })
  : null;
export function client() {
  if (!db)
    throw new Error(
      "Connect Supabase using the environment variables in .env.example.",
    );
  return db;
}
export function message(error: unknown) {
  const code =
    typeof error === "object" && error && "code" in error
      ? String(error.code)
      : "";
  const friendly: Record<string, string> = {
    "23505":
      "This record already exists. Check the floor number, saved model, or marker association.",
    "23503":
      "Choose related records from the same building and floor. Unlink existing markers before moving a space to another floor.",
    "23514":
      "Some values are invalid. Check the required fields, URL, numbers, and dates.",
    "23P01":
      "This space already has a company assignment during those dates. Choose a non-overlapping period.",
    "42501":
      "This building is unavailable in your workspace. Refresh the page or sign in again.",
  };
  if (friendly[code]) return friendly[code];
  return error instanceof Error
    ? error.message
    : typeof error === "object" && error && "message" in error
      ? String(error.message)
      : "Something went wrong. Please try again.";
}

// Public browsing must not wait for a stored admin session or token refresh.
let anonymousClient: NonNullable<typeof db> | undefined;
export function visitorClient() {
  if (!configured) throw new Error("The visitor experience is not configured.");
  return (anonymousClient ??= createClient(url, key, {
    auth: {
      storageKey: "connectlabs-public-visitor",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }));
}
