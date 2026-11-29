import { chromium, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const browser = await chromium.launch({ channel: "chrome", headless: false });
const results = [];
async function camera(page) {
  return page.evaluate(() => {
    const el = document.querySelector(".viewer-workspace");
    let fiber =
      el?.[Object.keys(el).find((k) => k.startsWith("__reactFiber$"))];
    while (fiber) {
      let hook = fiber.memoizedState;
      while (hook && typeof hook === "object") {
        const sdk = hook.memoizedState;
        if (sdk?.Camera?.pose?.subscribe && sdk?.Sweep?.current?.subscribe)
          return new Promise((resolve) => {
            let pose,
              current,
              a,
              b,
              finished = false;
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
        hook = hook.next;
      }
      fiber = fiber.return;
    }
    return null;
  });
}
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
    if (process.env.EQUIPMENT_PROXY)
      await context.route(
        "https://connectlabs.navme.space/**",
        async (route) => {
          const u = new URL(route.request().url());
          await route.fulfill({
            response: await route.fetch({
              url: process.env.EQUIPMENT_PROXY + u.pathname + u.search,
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
      verifiedAt: new Date().toISOString(),
      errors: [],
      chapters: [],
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
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
        { timeout: 65000 },
      );
      const tools = page.getByRole("button", {
        name: "Open viewer tools",
        exact: true,
      });
      if (await tools.isVisible()) await tools.click();
      await page
        .getByRole("button", { name: "Guided tours", exact: true })
        .click();
      const player = page.getByRole("dialog", {
        name: "Guided tours",
        exact: true,
      });
      await player
        .getByRole("combobox", { name: "Tour type" })
        .selectOption("equipment");
      await expect(
        player.getByRole("option", {
          name: "Equipment Tour (4 stops)",
          exact: true,
        }),
      ).toHaveCount(1);
      const frame = page.locator(".viewer-frame iframe");
      await frame.evaluate((el) =>
        el.setAttribute("data-real-tour", "retained"),
      );
      await player
        .getByRole("button", { name: "Start Tour", exact: true })
        .click();
      for (let chapter = 0; chapter < 4; chapter++) {
        await expect(player).toHaveAttribute("data-phase", "exploring", {
          timeout: 45000,
        });
        await player
          .getByRole("button", { name: "Pause tour", exact: true })
          .click();
        await player
          .getByRole("button", { name: "Tour details", exact: true })
          .click();
        await expect(player.locator(".equipment-chapter-items li")).toHaveCount(
          [6, 6, 4, 6][chapter],
        );
        const heading = await player
          .locator(".tour-preview-heading-copy > strong")
          .innerText();
        const items = await player
          .locator(".equipment-chapter-items li")
          .allTextContents();
        const observed = await camera(page);
        const room = published.spaces.find(
          (s) =>
            heading.startsWith(s.office_number + " ") ||
            heading === s.office_number,
        );
        const target = published.room_viewpoints.find(
          (v) => v.space_id === room?.id,
        );
        expect(Object.values(observed.current)).toContain(target.sweep_id);
        expect(observed.pose.mode).toBe("mode.inside");
        result.chapters.push({
          heading,
          items,
          expectedSweep: target.sweep_id,
          observed,
        });
        await expect(page.locator(".panorama-transition-cover")).toHaveCount(0);
        await page.screenshot({
          path:
            (process.env.EQUIPMENT_OUTPUT ||
              "/tmp/connectlabs-equipment-tour-") +
            viewport.width +
            "-chapter-" +
            (chapter + 1) +
            ".png",
        });
        if (chapter < 3) {
          await player
            .getByRole("button", { name: "Next stop", exact: true })
            .click();
          await expect(player).not.toHaveAttribute("data-phase", "traveling", {
            timeout: 45000,
          });
          const resume = player.getByRole("button", {
            name: "Resume tour",
            exact: true,
          });
          if (await resume.isVisible()) await resume.click();
        }
      }
      await expect(frame).toHaveAttribute("data-real-tour", "retained");
      expect(result.errors).toEqual([]);
      result.pass = true;
    } catch (e) {
      result.pass = false;
      result.error = e.message;
      await page
        .screenshot({
          path:
            (process.env.EQUIPMENT_OUTPUT ||
              "/tmp/connectlabs-equipment-tour-") +
            viewport.width +
            "-failure.png",
        })
        .catch(() => {});
    } finally {
      await context.close();
      console.log(JSON.stringify(result));
      await writeFile(
        process.env.EQUIPMENT_RESULT ||
          "/tmp/connectlabs-equipment-tour-results.json",
        JSON.stringify(results, null, 2),
      );
    }
    if (!result.pass) break;
  }
} finally {
  await browser.close();
}
if (results.some((r) => !r.pass)) process.exitCode = 1;
