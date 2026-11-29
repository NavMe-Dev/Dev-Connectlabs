import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { localMultilingualTourManifest } from "./lib/local-multilingual-tour-review.mjs";

const url = "http://localhost:5173/experience";
const candidates = JSON.parse(
  await readFile(
    new URL(
      "../artifacts/guided-tour-multilingual-review/production-candidates.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
if (candidates.status !== "review-required" || candidates.stops?.length !== 6)
  throw new Error(
    "The six-stop candidate set is unavailable for local review.",
  );
const localServer = await fetch(url, { method: "HEAD" }).catch(() => null);
if (!localServer?.ok)
  throw new Error(
    "Start the local app first with npm run dev -- --host localhost --port 5173.",
  );

const browser = await chromium.launch({ channel: "chrome", headless: false });
const context = await browser.newContext();
let overlaid = 0;
let blockedWrites = 0;
const readOnlyRpc = new Set([
  "spatial_public_experience",
  "guided_tour_published",
  "guided_tour_public_list",
  "guided_tour_public_status",
]);
await context.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  if (
    !["GET", "HEAD"].includes(request.method()) &&
    !(request.method() === "POST" && readOnlyRpc.has(path.split("/rpc/")[1]))
  ) {
    blockedWrites++;
    return route.abort("blockedbyclient");
  }
  if (!path.endsWith("/rpc/guided_tour_published")) return route.continue();
  const response = await route.fetch();
  if (!response.ok()) return route.fulfill({ response });
  const manifest = await response.json();
  if (!manifest) return route.fulfill({ response });
  try {
    const reviewed = localMultilingualTourManifest(manifest, candidates);
    if (reviewed !== manifest) overlaid++;
    return route.fulfill({ response, json: reviewed });
  } catch (error) {
    console.error("Local multilingual review stopped:", error);
    return route.abort();
  }
});

const page = await context.newPage();
page.on("pageerror", (error) => console.error("Browser error:", error.message));
await page.goto(url);
console.log(
  `Local review opened at ${url}. Open a Guided Tour and choose a language.`,
);
console.log(
  "The browser overlays only the six unapproved candidate tracks; production is read-only.",
);
console.log("Production write requests are blocked in this review window.");
console.log("Close the Chrome window to end the review session.");
await new Promise((resolve) => browser.once("disconnected", resolve));
console.log(
  `Review session ended. Overlaid manifests: ${overlaid}; blocked writes: ${blockedWrites}.`,
);
