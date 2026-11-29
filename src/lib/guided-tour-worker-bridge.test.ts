import { describe, expect, it, vi } from "vitest";
import {
  createGenerationHandler,
  type GenerationHandlerDependencies,
} from "../../supabase/functions/_shared/guided-tour-generation-handler";

const secret = "private-worker-test-secret-32-characters";
function fixture(overrides: Partial<GenerationHandlerDependencies> = {}) {
  const deps: GenerationHandlerDependencies = {
    allowedOrigins: [],
    enabled: () => true,
    configured: () => true,
    provider: "local-chatterbox",
    workerSecret: secret,
    authorize: vi.fn(async () => "owner"),
    rpc: vi.fn(async () => []),
    process: vi.fn(async () => true),
    wake: vi.fn(),
    workerCall: vi.fn(async () => ({
      id: "leased-job",
      lease_token: "private-lease",
    })),
    ...overrides,
  };
  const handler = createGenerationHandler(deps);
  const request = (
    headers: Record<string, string> = {},
    body: unknown = {
      action: "worker-call",
      method: "rpc",
      payload: { action: "claim", args: {} },
    },
  ) =>
    handler(
      new Request(
        "https://project.supabase.co/functions/v1/guided-tour-generation-worker",
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify(body),
        },
      ),
    );
  return { deps, request };
}

describe("restricted narration worker bridge", () => {
  it.each<Record<string, string>>([
    {},
    { Authorization: "Bearer valid-administrator-token" },
    { "x-guided-tour-worker": "wrong-worker-secret" },
    { "x-guided-tour-worker": `${secret}x` },
  ])(
    "never grants worker access to missing or incorrect secrets: %j",
    async (headers) => {
      const { deps, request } = fixture();
      const response = await request(headers);
      expect(response.status).toBe(403);
      expect(deps.workerCall).not.toHaveBeenCalled();
      expect(deps.authorize).not.toHaveBeenCalled();
      expect(deps.rpc).not.toHaveBeenCalled();
    },
  );

  it("rejects browser origins even with the worker secret", async () => {
    const { deps, request } = fixture();
    const response = await request({
      Origin: "https://connectlabs.navme.space",
      "x-guided-tour-worker": secret,
    });
    expect(response.status).toBe(403);
    expect(deps.workerCall).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([
    {},
    { Origin: "https://connectlabs.navme.space" },
  ])(
    "rejects worker calls through the public admin endpoint: %j",
    async (headers) => {
      const { deps, request } = fixture({
        allowedOrigins: ["https://connectlabs.navme.space"],
      });
      const response = await request({
        ...headers,
        "x-guided-tour-worker": secret,
        Authorization: "Bearer owner-token",
      });
      expect(response.status).toBe(403);
      expect(deps.workerCall).not.toHaveBeenCalled();
      expect(deps.authorize).not.toHaveBeenCalled();
    },
  );

  it("only passes authenticated server calls through the worker endpoint", async () => {
    const { deps, request } = fixture();
    const response = await request({ "x-guided-tour-worker": secret });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      result: { id: "leased-job", lease_token: "private-lease" },
    });
    expect(deps.workerCall).toHaveBeenCalledExactlyOnceWith("rpc", {
      action: "claim",
      args: {},
    });
    expect(deps.authorize).not.toHaveBeenCalled();
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([{ enabled: () => false }, { workerCall: undefined }])(
    "does no work when the bridge is disabled or absent",
    async (overrides) => {
      const workerCall = vi.fn(async () => ({}));
      const { request } = fixture({ workerCall, ...overrides });
      const response = await request({ "x-guided-tour-worker": secret });
      expect(response.status).toBe(409);
      expect(workerCall).not.toHaveBeenCalled();
    },
  );

  it.each([
    { action: "worker-call", method: "rpc", payload: [] },
    { action: "worker-call", method: "rpc", payload: null },
    { action: "worker-call", method: 123, payload: {} },
  ])(
    "rejects malformed worker messages before privileged execution",
    async (body) => {
      const { deps, request } = fixture();
      expect(
        (await request({ "x-guided-tour-worker": secret }, body)).status,
      ).toBe(400);
      expect(deps.workerCall).not.toHaveBeenCalled();
    },
  );
});
