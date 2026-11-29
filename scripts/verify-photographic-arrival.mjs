import { chromium, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const workingTreeDirty = !!execFileSync(
  "git",
  [
    "status",
    "--porcelain",
    "--untracked-files=no",
    "--",
    "src",
    "scripts/verify-photographic-arrival.mjs",
  ],
  { encoding: "utf8" },
).trim();
const browser = await chromium.launch({ channel: "chrome", headless: false });
const results = [];
try {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport,
      isMobile: viewport.width < 900,
      hasTouch: viewport.width < 900,
    });
    await context.addInitScript(() =>
      Object.defineProperty(navigator, "doNotTrack", { get: () => "1" }),
    );
    if (process.env.ARRIVAL_PROXY)
      await context.route(
        "https://connectlabs.navme.space/**",
        async (route) => {
          const u = new URL(route.request().url());
          await route.fulfill({
            response: await route.fetch({
              url: process.env.ARRIVAL_PROXY + u.pathname + u.search,
            }),
          });
        },
      );
    await context.route("**/*", (route) => {
      const r = route.request(),
        u = new URL(r.url());
      return /\.supabase\.co$/.test(u.hostname) &&
        !["GET", "HEAD", "OPTIONS"].includes(r.method()) &&
        u.pathname != "/rest/v1/rpc/spatial_public_experience" &&
        !u.pathname.startsWith("/storage/v1/object/sign/")
        ? route.abort()
        : route.fallback();
    });
    const result = {
      viewport,
      sourceCommit,
      workingTreeDirty,
      verifiedAt: new Date().toISOString(),
      errors: [],
      surfaces: [],
      publication: undefined,
    };
    results.push(result);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => result.errors.push(e.message));
    let published;
    page.on("response", async (response) => {
      if (response.url().includes("/rpc/spatial_public_experience"))
        published = await response.json().catch(() => null);
    });
    try {
      await page.goto("https://connectlabs.navme.space/experience");
      await page
        .getByRole("button", { name: "Explore the Space", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      const search = page.getByRole("searchbox", {
        name: "Search all spaces and equipment",
        exact: true,
      });
      await search.fill("C4");
      await page.locator(".global-search-space").click();
      const launcher = page.getByRole("button", {
        name: "C-4 · Space details",
        exact: true,
      });
      if (await launcher.isVisible()) await launcher.click();
      const details = page.getByRole("region", {
        name: "Details for C-4",
        exact: true,
      });
      await expect(details).toBeVisible();
      await page.evaluate(() => {
        window.__arrivalSurfaces = [];
        const record = () => {
          const cover = document.querySelector(".panorama-transition-cover");
          const startup = document.querySelector(".viewer-presentation-cover");
          const state = {
            time: Math.round(performance.now()),
            phase: cover?.getAttribute("data-phase") || "idle",
            photo: !!cover?.querySelector(":scope > img"),
            startup: !!startup,
            view: document
              .querySelector("main.experience")
              ?.getAttribute("data-floor-view"),
          };
          const before = window.__arrivalSurfaces.at(-1);
          if (
            !before ||
            JSON.stringify({ ...before, time: 0 }) !==
              JSON.stringify({ ...state, time: 0 })
          )
            window.__arrivalSurfaces.push(state);
        };
        window.__arrivalObserver = new MutationObserver(record);
        window.__arrivalObserver.observe(
          document.querySelector(".experience"),
          { subtree: true, attributes: true, childList: true },
        );
        record();
      });
      await details
        .getByRole("button", { name: "Take Me There", exact: true })
        .click();
      await expect(
        page
          .locator(".viewer-presentation-cover, .panorama-transition-cover")
          .first(),
      ).toBeVisible();
      await page.screenshot({
        path:
          (process.env.ARRIVAL_OUTPUT || "/tmp/connectlabs-arrival-real-") +
          viewport.width +
          "-preparing.png",
      });
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
        { timeout: 65000 },
      );
      await expect(page.locator(".panorama-transition-cover")).toBeVisible({
        timeout: 15000,
      });
      if (await page.locator(".panorama-transition-cover").count())
        await page.screenshot({
          path:
            (process.env.ARRIVAL_OUTPUT || "/tmp/connectlabs-arrival-real-") +
            viewport.width +
            "-holding.png",
        });
      const stop = page.getByRole("button", {
        name: "Stop animation",
        exact: true,
      });
      await expect(stop).toBeVisible({ timeout: 30000 });
      await expect(
        page.locator(".panorama-transition-cover, .viewer-presentation-cover"),
      ).toHaveCount(0, { timeout: 35000 });
      await expect(page.getByRole("button", { name: "Look left", exact: true }))
        .toBeVisible({ timeout: 10000 })
        .catch(() => {});
      if (await stop.isVisible()) await stop.click();
      result.surfaces = await page.evaluate(() => window.__arrivalSurfaces);
      const room = published.spaces.find((s) => s.office_number === "C-4");
      const target = published.room_viewpoints.find(
        (v) => v.space_id === room.id,
      );
      result.publication = {
        room: room.office_number,
        sweep: target?.sweep_id,
        model: target?.model_id,
      };
      result.camera = await page.evaluate(() => {
        const el = document.querySelector(".viewer-workspace");
        let fiber =
          el?.[Object.keys(el).find((k) => k.startsWith("__reactFiber$"))];
        while (fiber) {
          let hook = fiber.memoizedState;
          while (hook && typeof hook === "object") {
            const sdk = hook.memoizedState;
            if (
              sdk?.Camera?.pose?.subscribe &&
              sdk?.Sweep?.current?.subscribe
            ) {
              return new Promise((resolve) => {
                let pose, current, a, b;
                let finished = false;
                const done = () => {
                  if (!pose || !current || finished) return;
                  finished = true;
                  setTimeout(() => {
                    a?.cancel();
                    b?.cancel();
                    resolve({ pose, current });
                  }, 0);
                };
                a = sdk.Camera.pose.subscribe((v) => {
                  pose = { mode: v.mode, sweep: v.sweep, position: v.position };
                  done();
                });
                b = sdk.Sweep.current.subscribe((v) => {
                  current = { id: v.id, sid: v.sid, uuid: v.uuid };
                  done();
                });
                setTimeout(() => {
                  if (!finished) {
                    finished = true;
                    a?.cancel();
                    b?.cancel();
                    resolve({ pose, current });
                  }
                }, 3000);
              });
            }
            hook = hook.next;
          }
          fiber = fiber.return;
        }
        return null;
      });
      expect(Object.values(result.camera.current)).toContain(target.sweep_id);
      expect(result.camera.pose.mode).toBe("mode.inside");
      expect(result.errors).toEqual([]);
      await page.screenshot({
        path:
          (process.env.ARRIVAL_OUTPUT || "/tmp/connectlabs-arrival-real-") +
          viewport.width +
          "-arrived.png",
      });
      result.pass = true;
    } catch (e) {
      result.pass = false;
      result.error = e.message;
      result.surfaces = await page
        .evaluate(() => window.__arrivalSurfaces || [])
        .catch(() => []);
      await page
        .screenshot({
          path:
            (process.env.ARRIVAL_OUTPUT || "/tmp/connectlabs-arrival-real-") +
            viewport.width +
            "-failure.png",
        })
        .catch(() => {});
    } finally {
      await context.close();
      console.log(JSON.stringify(result));
      await writeFile(
        process.env.ARRIVAL_RESULT || "/tmp/connectlabs-arrival-real.json",
        JSON.stringify(results, null, 2),
      );
    }
    if (!result.pass) break;
  }
} finally {
  await browser.close();
}
if (results.some((r) => !r.pass)) process.exitCode = 1;
