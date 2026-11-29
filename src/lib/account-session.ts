import { client } from "./client";

export class AccountSessionError extends Error {
  constructor() {
    super("Your sign-in has expired. Sign in again to create a user.");
    this.name = "AccountSessionError";
  }
}

export async function signInAgain(): Promise<void> {
  const { error } = await client().auth.signOut({ scope: "local" });
  if (error) throw error;
  window.location.assign("/admin");
}
