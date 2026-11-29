import { chromium } from "@playwright/test";
process.loadEnvFile(".env");
const key = process.env.VITE_MATTERPORT_SDK_KEY;
const browser = await chromium.launch({
  channel: "chrome",
  headless: false,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.on("console", (msg) => {
    if (msg.text().startsWith("probe:")) console.log(msg.text());
  });
  await page.goto("http://127.0.0.1:5173");
  const report = await Promise.race([
    page.evaluate(
      async ({ key }) => {
        document.body.innerHTML = "";
        const iframe = document.createElement("iframe");
        iframe.style = "width:100%;height:900px";
        iframe.src = `https://my.matterport.com/show/?m=3fQTGVuERsL&play=1&applicationKey=${key}`;
        document.body.append(iframe);
        const { connectMatterport } =
          await import("/src/lib/matterport-sdk.ts");
        const { captureViewpoint, navigateToRoom } =
          await import("/src/lib/room-navigation.ts");
        console.log("probe: connecting");
        const connection = await connectMatterport(
          iframe,
          key,
          new AbortController().signal,
          60000,
        );
        const sdk = connection.sdk;
        console.log("probe: connected");
        let pose, current;
        let sweeps = [];
        const subs = [
          sdk.Camera.pose.subscribe((v) => (pose = v)),
          sdk.Sweep.current.subscribe((v) => (current = v)),
          sdk.Sweep.data.subscribe({
            onCollectionUpdated: (c) => (sweeps = Object.values(c)),
          }),
        ];
        await new Promise((r) => setTimeout(r, 1500));
        const scan = {
          id: "probe-scan",
          building_id: "probe-property",
          model_id: "3fQTGVuERsL",
        };
        // SDK location probes only. No real room entrance is inferred or persisted.
        const target = captureViewpoint(
          scan,
          { id: "probe-room", building_id: scan.building_id },
          pose,
          current,
          sweeps,
        );
        const other =
          sweeps.find(
            (s) =>
              s.enabled &&
              s.id !== target.sweep_id &&
              current.neighbors.includes(s.id),
          ) || sweeps.find((s) => s.enabled && s.id !== target.sweep_id);
        console.log("probe: captured, moving away");
        await sdk.Sweep.moveTo(other.id, {
          transition: sdk.Sweep.Transition.INSTANT,
        });
        console.log("probe: navigating saved target");
        await navigateToRoom(sdk, { id: "probe-target", ...target }, sweeps);
        await new Promise((r) => setTimeout(r, 500));
        const returned = current.id === target.sweep_id;
        const orientation = { x: pose.rotation.x, y: pose.rotation.y };
        console.log("probe: dollhouse");
        await sdk.Mode.moveTo(sdk.Mode.Mode.DOLLHOUSE);
        await new Promise((r) => setTimeout(r, 500));
        const projected = sdk.Conversion.worldToScreen(other.position, pose, {
          w: iframe.clientWidth,
          h: iframe.clientHeight,
        });
        console.log("probe: navigating saved target");
        await navigateToRoom(sdk, { id: "probe-target", ...target }, sweeps);
        await new Promise((r) => setTimeout(r, 500));
        const fromDollhouse =
          current.id === target.sweep_id && pose.mode === sdk.Mode.Mode.INSIDE;
        subs.forEach((s) => s.cancel());
        connection.dispose();
        return {
          captured: true,
          sweepCount: sweeps.length,
          returned,
          orientation,
          fromDollhouse,
          projected,
        };
      },
      { key },
    ),
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error("Live probe exceeded 90 seconds")),
        90000,
      ).unref(),
    ),
  ]);
  console.log(JSON.stringify(report, null, 2));
  if (!report.returned || !report.fromDollhouse)
    throw new Error("Real SDK navigation did not reach saved sweep");
} finally {
  await browser.close();
}
