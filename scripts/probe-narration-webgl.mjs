import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

// Local blank-page capability probe. It sends no production/provider requests.
const args = [
  "--use-angle=swiftshader",
  "--enable-webgl",
  "--ignore-gpu-blocklist",
  "--enable-unsafe-swiftshader",
];
const browser = await chromium.launch({ channel: "chrome", args });
try {
  const page = await browser.newPage();
  const contexts = await page.evaluate(() =>
    ["webgl", "webgl2"].map((type) => {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext(type, {
        failIfMajorPerformanceCaveat: false,
      });
      if (!gl) return { type, available: false };
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        type,
        available: true,
        version: gl.getParameter(gl.VERSION),
        renderer: debug
          ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
          : gl.getParameter(gl.RENDERER),
      };
    }),
  );
  const report = {
    tested_at: new Date().toISOString(),
    browser: await browser.version(),
    scope:
      "Local blank-page capability probe; software rendering only, not physical GPU/mobile performance.",
    software_renderer_requested: true,
    args,
    contexts,
    production_requests: 0,
    provider_requests: 0,
    passed: contexts.some((value) => value.available),
  };
  await mkdir("artifacts/guided-tour-production", { recursive: true });
  await writeFile(
    "artifacts/guided-tour-production/webgl-capability.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
