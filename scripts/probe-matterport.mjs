import { chromium } from "@playwright/test";
try {
  process.loadEnvFile(".env");
} catch {}
const key = process.env.VITE_MATTERPORT_SDK_KEY;
if (!key) throw new Error("VITE_MATTERPORT_SDK_KEY is missing.");
const origin = process.env.MATTERPORT_TEST_ORIGIN || "http://127.0.0.1:5173";
const model = process.env.MATTERPORT_TEST_MODEL || "3fQTGVuERsL";
const proxyLocal = process.argv.includes("--proxy-local");
const clean = (value) =>
  String(value)
    .replaceAll(key, "[redacted]")
    .replace(/[A-Za-z0-9_-]+@(?=https?:)/g, "[redacted]@");
const mobile = process.argv.includes("--mobile");
const browser = await chromium.launch({
  channel: "chrome",
  headless: !process.argv.includes("--headed"),
  args: process.argv.includes("--headed")
    ? []
    : [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
});
const viewport = mobile
  ? { width: 390, height: 844 }
  : { width: 1440, height: 1000 };
const page = await browser.newPage({ viewport });
if (proxyLocal) {
  await page.route(`${origin}/**`, async (route) => {
    const requested = new URL(route.request().url());
    if (requested.pathname === "/") {
      await route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><html><body></body></html>",
      });
      return;
    }
    const local = new URL(
      requested.pathname + requested.search,
      "http://127.0.0.1:5173",
    );
    const response = await route.fetch({ url: local.href });
    await route.fulfill({ response });
  });
}
const errors = [];
page.on("response", (response) => {
  if (response.status() >= 400) {
    const url = new URL(response.url());
    errors.push(`${response.status()} ${url.origin}${url.pathname}`);
  }
});
page.on("pageerror", (error) => errors.push(clean(error.message)));
page.on("console", (msg) => {
  if (msg.type() === "error") {
    const source = msg.location().url;
    if (source) {
      const url = new URL(source);
      errors.push(`${clean(msg.text())} (${url.origin}${url.pathname})`);
    } else errors.push(clean(msg.text()));
  }
});
try {
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  const report = await page.evaluate(
    async ({ key, model, viewport }) => {
      document.body.innerHTML = "";
      window.__matterportMessages = [];
      window.addEventListener("message", (event) => {
        if (!/^https:\/\/([a-z0-9-]+\.)*matterport\.com$/i.test(event.origin))
          return;
        try {
          window.__matterportMessages.push(
            JSON.parse(JSON.stringify(event.data)),
          );
        } catch {
          window.__matterportMessages.push(String(event.data));
        }
      });
      const frame = document.createElement("iframe");
      frame.style = "width:100%;height:900px;border:0";
      frame.allow = "fullscreen; xr-spatial-tracking; autoplay";
      const url = new URL("https://my.matterport.com/show/");
      url.search = new URLSearchParams({
        m: model,
        play: "1",
        applicationKey: key,
      }).toString();
      frame.src = url.href;
      document.body.appendChild(frame);
      try {
        const { connectMatterport } =
          await import("/src/lib/matterport-sdk.ts");
        const connection = await connectMatterport(
          frame,
          key,
          new AbortController().signal,
          60000,
        );
        const sdk = connection.sdk;
        const tags = [];
        const tagSubscription = sdk.Tag.data.subscribe({
          onAdded: (_, tag) => tags.push({ id: tag.id, label: tag.label }),
        });
        await new Promise((resolve) => setTimeout(resolve, 2000));
        const nativeTagCount = tags.length;
        const width = frame.clientWidth;
        const height = frame.clientHeight;
        const points = [
          { x: width * 0.5, y: height * 0.62 },
          { x: width * 0.5, y: height * 0.5 },
          { x: width * 0.38, y: height * 0.62 },
          { x: width * 0.62, y: height * 0.62 },
        ];
        let position = null;
        for (const point of points) {
          const hit = await sdk.Renderer.getWorldPositionData(point);
          if (hit.position) {
            position = hit.position;
            break;
          }
        }
        const modeChecks = [];
        let temporaryTagAdded = false;
        let temporaryTagObserved = false;
        let temporaryTagRemoved = false;
        if (position) {
          const ids = await sdk.Tag.add({
            label: "ConnectLabs probe",
            description: "Temporary SDK integration check",
            anchorPosition: position,
            stemVector: { x: 0, y: 0.3, z: 0 },
            color: { r: 0.35, g: 0.3, b: 0.85 },
          });
          temporaryTagAdded = ids.length === 1;
          await new Promise((resolve) => setTimeout(resolve, 500));
          temporaryTagObserved = tags.some((tag) => ids.includes(tag.id));
          for (const [method, configure] of [
            [
              "Tag.allowAction",
              () =>
                sdk.Tag.allowAction(ids[0], {
                  opening: false,
                  navigating: false,
                  docking: false,
                  sharing: false,
                }),
            ],
          ]) {
            try {
              await configure();
              modeChecks.push({ method, configured: true });
            } catch (error) {
              modeChecks.push({
                method,
                configured: false,
                error: String(error.message || error),
              });
            }
          }
          for (const mode of [
            sdk.Mode.Mode.DOLLHOUSE,
            sdk.Mode.Mode.FLOORPLAN,
            sdk.Mode.Mode.INSIDE,
          ]) {
            try {
              await sdk.Mode.moveTo(mode);
              modeChecks.push({
                mode,
                changed: true,
                customTagRetained: tags.some((tag) => ids.includes(tag.id)),
              });
            } catch (error) {
              modeChecks.push({
                mode,
                changed: false,
                error: String(error.message || error),
              });
            }
          }
          await sdk.Tag.remove(...ids);
          temporaryTagRemoved = true;
        }
        tagSubscription.cancel();
        connection.dispose();
        return {
          connected: true,
          phase: "PLAYING",
          viewport,
          pointer: !!sdk.Pointer?.intersection,
          tagApi: !!sdk.Tag?.add,
          nativeTagCount,
          raycastPosition: !!position,
          modeChecks,
          temporaryTagAdded,
          temporaryTagObserved,
          temporaryTagRemoved,
        };
      } catch (error) {
        return { connected: false, error: error.message };
      }
    },
    { key, model, viewport },
  );
  console.log(
    clean(
      JSON.stringify(
        { origin, model, ...report, errors: errors.slice(0, 12) },
        null,
        2,
      ),
    ),
  );
  console.log(
    JSON.stringify(
      {
        messages: await page.evaluate(() => window.__matterportMessages || []),
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        frameTitles: await page
          .frames()
          .slice(1)
          .map(async (f) => ({
            title: await f.title().catch(() => ""),
            text: (
              await f
                .locator("body")
                .innerText()
                .catch(() => "")
            ).slice(0, 1500),
          }))
          .reduce(async (p, c) => [...(await p), await c], Promise.resolve([])),
      },
      null,
      2,
    ),
  );
  await page.screenshot({ path: "/tmp/spatial-matterport-probe.png" });
} finally {
  await browser.close();
}
