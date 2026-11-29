import { client } from "./client";
import { AccountSessionError } from "./account-session";

export async function createAnalyticsAccount(input: {
  email: string;
  password: string;
  buildingIds: string[];
}): Promise<{ userId: string; email: string }> {
  const {
    data: { session },
    error,
  } = await client().auth.getSession();
  if (error || !session) throw new AccountSessionError();
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-analytics-user`,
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
        : "Client account creation is unavailable. Check the account setup and try again.",
    );
  if (typeof body.userId !== "string" || typeof body.email !== "string")
    throw new Error(
      "Account creation could not be confirmed. Check the account before retrying.",
    );
  return body;
}
