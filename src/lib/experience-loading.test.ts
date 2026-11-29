import { describe, expect, it, vi } from "vitest";
const clients = vi.hoisted(() => ({ visitor: vi.fn(), admin: vi.fn() }));
vi.mock("./client", () => ({
  visitorClient: clients.visitor,
  client: clients.admin,
}));
import { loadExperience } from "./experience";

function fixture() {
  const started: string[] = [];
  function read(name: string) {
    let resolve!: (value: any) => void;
    const promise = new Promise<any>((done) => {
      resolve = done;
    });
    const query = {
      then: (yes: any, no: any) => {
        started.push(name);
        return promise.then(yes, no);
      },
      abortSignal: vi.fn(() => query),
    };
    return { query, resolve };
  }
  const publication = read("publication"),
    equipment = read("equipment");
  const source = {
    rpc: vi.fn(() => publication.query),
    from: vi.fn(() => ({ select: () => ({ order: () => equipment.query }) })),
  };
  clients.visitor.mockReturnValue(source);
  clients.admin.mockReturnValue(source);
  return { started, publication, equipment };
}

describe("experience startup requests", () => {
  it("starts both independent reads before either completes and shares cancellation", async () => {
    const f = fixture();
    const controller = new AbortController();
    const pending = loadExperience(false, { signal: controller.signal });
    await vi.waitFor(() =>
      expect(f.started).toEqual(["publication", "equipment"]),
    );
    expect(f.publication.query.abortSignal).toHaveBeenCalledWith(
      controller.signal,
    );
    expect(f.equipment.query.abortSignal).toHaveBeenCalledWith(
      controller.signal,
    );
    f.equipment.resolve({ data: [{ id: "equipment" }], error: null });
    f.publication.resolve({
      data: { buildings: [{ id: "building" }] },
      error: null,
    });
    const result = await pending;
    expect(result.buildings).toEqual([
      { id: "building", public_published: true },
    ]);
    expect(result.equipment).toEqual([{ id: "equipment" }]);
  });

  it("still rejects denied publication instead of showing an equipment-only experience", async () => {
    const f = fixture();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const pending = loadExperience();
      f.publication.resolve({
        data: null,
        error: { code: "42501", message: "permission denied" },
      });
      f.equipment.resolve({ data: [{ id: "equipment" }], error: null });
      await expect(pending).rejects.toMatchObject({ kind: "denied" });
    } finally {
      log.mockRestore();
    }
  });
});
