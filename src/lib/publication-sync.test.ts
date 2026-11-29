import { afterEach, expect, it, vi } from "vitest";
import {
  publicationFetch,
  PUBLICATION_CHANGE_EVENT,
  PUBLICATION_CHANGE_KEY,
} from "./publication-sync";
import {
  publishedOccupancyStatus,
  publishedOccupancyColors,
} from "./occupancy";
afterEach(() => vi.unstubAllGlobals());
it("notifies other tabs only after successful relevant writes", async () => {
  const target = new EventTarget(),
    changed = vi.fn(),
    storage = { setItem: vi.fn() };
  target.addEventListener(PUBLICATION_CHANGE_EVENT, changed);
  vi.stubGlobal("window", target);
  vi.stubGlobal("localStorage", storage);
  const fetcher = vi
    .fn()
    .mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  await publicationFetch(
    "https://example.test/rest/v1/spatial_spaces?id=eq.room",
    { method: "PATCH" },
  );
  expect(changed).toHaveBeenCalledTimes(1);
  expect(storage.setItem).toHaveBeenCalledWith(
    PUBLICATION_CHANGE_KEY,
    expect.any(String),
  );
  await publicationFetch(
    "https://example.test/rest/v1/rpc/spatial_public_experience",
    { method: "POST" },
  );
  await publicationFetch("https://example.test/rest/v1/spatial_spaces", {
    method: "GET",
  });
  fetcher.mockResolvedValue(new Response("{}", { status: 400 }));
  await publicationFetch("https://example.test/rest/v1/spatial_spaces", {
    method: "PATCH",
  });
  expect(changed).toHaveBeenCalledTimes(1);
});
it("does not turn undisclosed occupancy into a reservation", () => {
  expect(publishedOccupancyStatus(null)).toBe("Unknown");
  expect(publishedOccupancyStatus("Unknown")).toBe("Unknown");
  expect(publishedOccupancyStatus("Reserved")).toBe("Reserved");
  expect(publishedOccupancyColors.Unknown).not.toBe(
    publishedOccupancyColors.Reserved,
  );
});
