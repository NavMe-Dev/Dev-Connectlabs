import { describe, it, expect } from "vitest";
import { parseScan, embedUrl, validPosition } from "./matterport";
describe("saved Matterport scan URLs", () => {
  it("extracts the model while retaining the original URL", () => {
    const url = "https://my.matterport.com/show/?m=abcdefghijk&play=1";
    expect(parseScan(url)).toMatchObject({
      model_id: "abcdefghijk",
      original_url: url,
    });
  });
  it("accepts supported regional Showcase and a path without trailing slash", () => {
    expect(
      parseScan("https://my.matterportvr.cn/show?m=abcdefghijk").host,
    ).toBe("my.matterportvr.cn");
  });
  it.each([
    "javascript:alert(1)",
    "http://my.matterport.com/show/?m=abcdefghijk",
    "https://my.matterport.com.evil.example/show/?m=abcdefghijk",
    "https://evil.example/show/?m=abcdefghijk",
    "https://my.matterport.com/show/?m=short",
    "https://my.matterport.com/show/",
    "https://user:pass@my.matterport.com/show/?m=abcdefghijk",
    "https://my.matterport.com/show/?m=abcdefghijk&m=zyxwvutsrqp",
    "https://my.matterport.com:444/show/?m=abcdefghijk",
    "https://my.matterport.com/other/?m=abcdefghijk",
  ])("rejects unsafe or invalid input %s", (url) =>
    expect(() => parseScan(url)).toThrow(),
  );
  it("builds a clean unbranded embed without accepting user-supplied parameters", () =>
    expect(
      embedUrl("https://my.matterport.com/show/?m=abcdefghijk&mls=2"),
    ).toBe(
      "https://my.matterport.com/show/?m=abcdefghijk&play=1&brand=0&title=2&qs=1",
    ));
  it("rejects invalid model coordinates", () => {
    expect(validPosition({ x: 1, y: 2, z: 3 })).toBe(true);
    expect(validPosition({ x: NaN, y: 2, z: 3 })).toBe(false);
    expect(validPosition({ x: Infinity, y: 2, z: 3 })).toBe(false);
  });
});

it("sets applicationKey on an existing iframe URL for the official SDK connection", () => {
  const url = new URL(
    embedUrl(
      "https://my.matterport.com/show/?m=abcdefghijk",
      "test-application-key",
    ),
  );
  expect(url.searchParams.get("applicationKey")).toBe("test-application-key");
  expect(url.searchParams.get("m")).toBe("abcdefghijk");
  expect(url.searchParams.get("brand")).toBe("0");
  expect(url.searchParams.get("title")).toBe("2");
});

it("suppresses duplicate public controls while preserving SDK viewing modes and tags", () => {
  const url = new URL(
    embedUrl("https://my.matterport.com/show/?m=abcdefghijk", "test-key", true),
  );
  for (const flag of ["gt", "hr", "vr", "search", "help", "measurements"])
    expect(url.searchParams.get(flag)).toBe("0");
  for (const flag of ["dh", "fp", "mt", "f"])
    expect(url.searchParams.has(flag)).toBe(false);
  expect(url.searchParams.get("applicationKey")).toBe("test-key");
  expect(url.searchParams.get("m")).toBe("abcdefghijk");
});
