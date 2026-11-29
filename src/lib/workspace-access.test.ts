import { describe, expect, it, vi } from "vitest";
vi.mock("./client", () => ({ client: vi.fn() }));
import { firstWorkspacePath, parseWorkspaceAccess } from "./workspace-access";

const sections = {
  analytics: "none",
  spaces: "view",
  companies: "none",
  equipment: "manage",
  enquiries: "none",
};
describe("verified workspace routing", () => {
  it("supports existing owner and Analytics-only access responses", () => {
    const owner = parseWorkspaceAccess({ analytics_only: false });
    expect(owner.managed_user).toBe(false);
    expect(owner.sections.spaces).toBe("manage");
    const analytics = parseWorkspaceAccess({ analytics_only: true });
    expect(analytics.sections.spaces).toBe("none");
    expect(firstWorkspacePath(analytics)).toBe("/analytics");
  });
  it("routes section users only to a granted section", () => {
    const result = parseWorkspaceAccess({
      analytics_only: false,
      managed_user: true,
      sections,
    });
    expect(result.sections).toEqual(sections);
    expect(firstWorkspacePath(result)).toBe("/sections?section=spaces");
  });
  it("leaves revoked users restricted with no granted sections", () => {
    const result = parseWorkspaceAccess({
      analytics_only: false,
      managed_user: true,
      sections: {
        analytics: "none",
        spaces: "none",
        companies: "none",
        equipment: "none",
        enquiries: "none",
      },
    });
    expect(firstWorkspacePath(result)).toBe("/sections");
  });
  it.each([
    null,
    [],
    {},
    { analytics_only: "false" },
    { analytics_only: false, managed_user: "false" },
    { analytics_only: false, managed_user: true },
    {
      analytics_only: false,
      managed_user: true,
      sections: { ...sections, analytics: "manage" },
    },
    {
      analytics_only: false,
      managed_user: true,
      sections: { ...sections, equipment: "owner" },
    },
  ])("rejects incomplete or invalid permission data: %j", (value) => {
    expect(() => parseWorkspaceAccess(value)).toThrow("could not be verified");
  });
});
