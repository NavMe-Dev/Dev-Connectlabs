import assert from "node:assert/strict";
import test from "node:test";
import { AuthSessionMissingError } from "@supabase/supabase-js";
import {
  AccountAuthorizationError,
  requireAccountSession,
} from "../supabase/functions/_shared/account-session.ts";

const owner = { id: "verified-owner" };

function expectAuthorizationError(user, source, status, code) {
  let actual;
  assert.throws(
    () => requireAccountSession(user, source),
    (error) => {
      actual = error;
      return (
        error instanceof AccountAuthorizationError &&
        error.status === status &&
        error.code === code
      );
    },
  );
  return actual;
}

test("a successfully verified session returns its owner identity", () => {
  assert.equal(requireAccountSession(owner, null), owner.id);
});

test("missing, revoked and invalid sessions require sign-in instead of property ownership", () => {
  for (const source of [
    null,
    { code: "session_not_found", status: 403 },
    { code: "bad_jwt", status: 401 },
    { code: "jwt_expired", status: 401 },
    new AuthSessionMissingError(),
  ]) {
    const error = expectAuthorizationError(
      null,
      source,
      401,
      "reauthentication_required",
    );
    assert.match(error.message, /sign in again/i);
    assert.doesNotMatch(error.message, /property owner/i);
  }
});

test("an authentication failure cannot authorize a returned identity", () => {
  expectAuthorizationError(
    owner,
    { code: "session_not_found", status: 403 },
    401,
    "reauthentication_required",
  );
});

test("Auth infrastructure failures remain unavailable, including misleading HTTP 403", () => {
  for (const source of [
    { name: "AuthRetryableFetchError", status: 0 },
    { name: "AuthApiError", status: 503, code: "unexpected_failure" },
    { name: "AuthApiError", status: 403 },
    { name: "AuthUnknownError" },
  ]) {
    for (const user of [null, owner])
      expectAuthorizationError(user, source, 503, "authorization_unavailable");
  }
});

test("authorization errors never expose provider details or request credentials", () => {
  const sensitive = "private-owner-token-and-password";
  for (const source of [
    { code: "session_not_found", status: 403, message: sensitive },
    { name: "AuthRetryableFetchError", status: 0, message: sensitive },
  ]) {
    const expectedStatus = source.code === "session_not_found" ? 401 : 503;
    const expectedCode =
      expectedStatus === 401
        ? "reauthentication_required"
        : "authorization_unavailable";
    const error = expectAuthorizationError(
      null,
      source,
      expectedStatus,
      expectedCode,
    );
    assert.ok(!String(error).includes(sensitive));
    assert.ok(!JSON.stringify(error).includes(sensitive));
  }
});
