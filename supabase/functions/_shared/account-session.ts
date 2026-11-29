export class AccountAuthorizationError extends Error {
  readonly status: 401 | 503;
  readonly code: "reauthentication_required" | "authorization_unavailable";
  constructor(
    status: 401 | 503,
    message: string,
    code: "reauthentication_required" | "authorization_unavailable",
  ) {
    super(message);
    this.name = "AccountAuthorizationError";
    this.status = status;
    this.code = code;
  }
}

const sessionCodes = new Set([
  "session_not_found",
  "session_expired",
  "bad_jwt",
  "jwt_expired",
  "refresh_token_not_found",
  "refresh_token_already_used",
  "user_not_found",
]);

export function requireAccountSession(
  user: { id: string } | null,
  error: { code?: string; status?: number; name?: string } | null,
): string {
  if (
    error &&
    !sessionCodes.has(error.code || "") &&
    error.status !== 401 &&
    error.name !== "AuthSessionMissingError"
  ) {
    throw new AccountAuthorizationError(
      503,
      "Your sign-in could not be verified right now. Please retry.",
      "authorization_unavailable",
    );
  }
  if (error || !user) {
    throw new AccountAuthorizationError(
      401,
      "Your sign-in has expired. Sign in again to create a user.",
      "reauthentication_required",
    );
  }
  return user.id;
}
