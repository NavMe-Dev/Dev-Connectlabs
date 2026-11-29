import { chromium } from "@playwright/test";
import fs from "node:fs";
const origin = process.env.MATTERPORT_TEST_ORIGIN || "http://127.0.0.1:5173";
const model = process.env.MATTERPORT_TEST_MODEL || "3fQTGVuERsL";
const browser = await chromium.launch({ channel: "chrome", headless: false });
const reports = [];
fs.mkdirSync("test-results/matterport-live", { recursive: true });
try {
  for (const device of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      isMobile: device.name === "mobile",
      hasTouch: device.name === "mobile",
    });
    const page = await context.newPage();
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    await page.evaluate((model) => {
      document.body.innerHTML = "";
      document.body.style.margin = "0";
      const frame = document.createElement("iframe");
      frame.title = "Live authorized Matterport test";
      frame.src = `https://my.matterport.com/show/?m=${model}&play=1`;
      frame.style = "width:100%;height:100dvh;border:0";
      frame.allow = "fullscreen; xr-spatial-tracking; autoplay";
      document.body.appendChild(frame);
    }, model);
    await page.waitForTimeout(15000);
    const frame = page
      .frames()
      .find((f) => f.url().startsWith("https://my.matterport.com/show"));
    if (!frame) throw new Error("Matterport iframe did not load.");
    const report = {
      device: device.name,
      title: await frame.title(),
      text: (
        await frame
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(0, 500),
      canvasCount: await frame.locator("canvas").count(),
      modes: [],
      errors: [],
    };
    report.modelUnavailable = /model not available/i.test(report.text);
    for (const [mode, label] of [
      ["dollhouse", /^View Dollhouse/],
      ["floorplan", /^View Floor Plan/],
      ["walkthrough", /^Explore 3D Space/],
    ]) {
      try {
        const control = frame.getByRole("button", { name: label });
        await control.click({ timeout: 10000 });
        await page.waitForTimeout(2500);
        await page.screenshot({
          path: `test-results/matterport-live/${device.name}-${mode}.png`,
        });
        report.modes.push({
          mode,
          clicked: true,
          canvasVisible: await frame.locator("canvas").first().isVisible(),
        });
      } catch (error) {
        report.errors.push({ mode, error: error.message.split("\n")[0] });
      }
    }
    report.measurementControl = await frame
      .getByRole("button", { name: "Measurements", exact: true })
      .count();
    await page.screenshot({
      path: `test-results/matterport-live/${device.name}-direct.png`,
    });
    reports.push(report);
    await context.close();
  }
  console.log(JSON.stringify({ origin, model, reports }, null, 2));
  fs.writeFileSync(
    "test-results/matterport-live/native-report.json",
    JSON.stringify({ origin, model, reports }, null, 2),
  );
} finally {
  await browser.close();
}
