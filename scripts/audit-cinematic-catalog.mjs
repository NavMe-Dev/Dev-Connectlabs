// Offline audit of a public catalog captured from the app's existing SDK.
// Usage: node scripts/audit-cinematic-catalog.mjs catalog.json [report.json]
// Requires Node22.15+ for public synchronous module hooks. No server/browser,
// network requests, SDK commands or production records are created here.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const input = resolve(
  process.argv[2] || "/tmp/connectlabs-cinematic-audit/catalog.json",
);
const output = resolve(
  process.argv[3] || `${dirname(input)}/offline-report.json`,
);
const catalog = JSON.parse(readFileSync(input, "utf8"));
const sourceRoot = pathToFileURL(`${root}/src/`).href;
if (typeof nodeModule.registerHooks !== "function")
  throw new Error("Run the offline catalog audit with Node22.15 or newer.");

// Load the actual checked-out TypeScript helpers, including their actual JSON
// translations. This resolver only adds source extensions; it stubs no module.
const loader = nodeModule.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith(".") &&
      context.parentURL?.startsWith(sourceRoot)
    ) {
      const target = new URL(specifier, context.parentURL);
      for (const suffix of ["", ".ts", ".tsx", "/index.ts"]) {
        const candidate = new URL(`${target.href}${suffix}`);
        if (existsSync(candidate) && statSync(candidate).isFile())
          return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(sourceRoot) && url.endsWith(".json"))
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${readFileSync(new URL(url), "utf8")}`,
      };
    if (url.startsWith(sourceRoot) && url.endsWith(".ts"))
      return {
        format: "module",
        shortCircuit: true,
        source: nodeModule.stripTypeScriptTypes(
          readFileSync(new URL(url), "utf8"),
          {
            mode: "strip",
            sourceUrl: url,
          },
        ),
      };
    return nextLoad(url, context);
  },
});
let planCinematicJourney;
let guidedTourStops;
let roomViewpoint;
let nearestEquipmentSweep;
const plannerFile = resolve(root, "src/lib/cinematic-camera.ts");
const plannerHash = existsSync(plannerFile)
  ? createHash("sha256").update(readFileSync(plannerFile)).digest("hex")
  : null;
try {
  ({ guidedTourStops } = await import(
    pathToFileURL(resolve(root, "src/lib/guided-tour-stops.ts")).href
  ));
  ({ roomViewpoint } = await import(
    pathToFileURL(resolve(root, "src/lib/room-navigation.ts")).href
  ));
  ({ nearestEquipmentSweep } = await import(
    pathToFileURL(resolve(root, "src/lib/equipment.ts")).href
  ));
  if (plannerHash)
    ({ planCinematicJourney } = await import(pathToFileURL(plannerFile).href));
} finally {
  loader.deregister();
}

const finite = (point) =>
  point &&
  [point.x, point.y, point.z].every(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
const normalize = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;
const angleDistance = (a, b) => Math.abs(normalize(a - b));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const facing = (point, anchor) => {
  const x = anchor.x - point.x,
    y = anchor.y - point.y,
    z = anchor.z - point.z;
  return Math.hypot(x, y, z) < 0.05
    ? null
    : {
        x: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI,
        y: (Math.atan2(-x, -z) * 180) / Math.PI,
      };
};
const label = (row) =>
  [...new Set([row.office_number, row.name].filter(Boolean))].join(" · ");
const scan = catalog.publication.scans.find(
  (row) => row.model_id === catalog.activeModelId,
);
if (!scan)
  throw new Error("The captured active model has no matching published scan.");
const data = { ...catalog.publication, equipment: catalog.equipment || [] };
const sweeps = catalog.sdk.sweeps;
const enabled = sweeps.filter(
  (row) => row.enabled === true && row.id && finite(row.position),
);
const lookup = new Map();
for (const point of enabled)
  for (const id of [point.id, point.sid, point.uuid].filter(Boolean))
    lookup.set(id, point);
const tours = guidedTourStops(data, scan, true);
const mapped = [],
  missing = [];
for (const room of data.spaces.filter(
  (row) =>
    row.building_id === scan.building_id &&
    !row.archived_at &&
    row.public_published !== false,
)) {
  const saved = roomViewpoint(data, scan, room.id);
  const point = saved && lookup.get(saved.sweep_id);
  if (!saved || !point) {
    missing.push({
      kind: "room",
      id: room.id,
      label: label(room),
      reason: !saved
        ? "No valid saved viewpoint"
        : "Saved sweep is not enabled",
    });
    continue;
  }
  mapped.push({
    kind: "room",
    id: room.id,
    label: label(room),
    sweepId: point.id,
    heading: { x: saved.rotation_x, y: normalize(saved.rotation_y) },
    savedPositionDelta: distance(
      { x: saved.position_x, y: saved.position_y, z: saved.position_z },
      point.position,
    ),
  });
}
for (const row of data.equipment.filter(
  (row) =>
    row.scan_id === scan.id &&
    row.model_id === scan.model_id &&
    row.building_id === scan.building_id,
)) {
  const point = nearestEquipmentSweep(row, sweeps);
  if (!point) {
    missing.push({
      kind: "equipment",
      id: row.id,
      label: label(row),
      reason: "No finite published anchor/enabled sweep",
    });
    continue;
  }
  const anchor = { x: row.position_x, y: row.position_y, z: row.position_z };
  mapped.push({
    kind: "equipment",
    id: row.id,
    label: label(row),
    sweepId: point.id,
    heading: facing(point.position, anchor),
    anchorDistance: distance(point.position, anchor),
  });
}
const stops = Object.fromEntries(
  Object.entries(tours).map(([kind, rows]) => [
    kind,
    rows.map((stop) => ({
      id: stop.id,
      label: label(stop.row),
      mapped: mapped.some((poi) => poi.id === stop.row.id),
    })),
  ]),
);
const destinations = [...new Set(mapped.map((poi) => poi.sweepId))].map(
  (sweepId) => ({
    sweepId,
    labels: mapped
      .filter((poi) => poi.sweepId === sweepId)
      .map((poi) => poi.label),
  }),
);
const destinationIndex = new Map(
  destinations.map((row, index) => [row.sweepId, index]),
);
const report = {
  date: new Date().toISOString(),
  modelId: scan.model_id,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
  plannerSourceSha256: plannerHash,
  publicPolicy: {
    avoidMeshTravel: true,
    translatedLocationChange:
      "One650ms native fade to the final real photographic capture",
    samePoint: "Native rotation/reframing allowed without translating",
  },
  plannerAvailable: typeof planCinematicJourney === "function",
  qualification:
    "Offline metadata, eligibility and planner invariants only. No scene was visually certified and no navigation was executed.",
  capturedGraphMetadata: {
    floorRecords: enabled.filter(
      (point) => point.floorInfo || point.floor !== undefined,
    ).length,
    alignmentRecords: enabled.filter(
      (point) => point.alignmentType !== undefined,
    ).length,
    limitation:
      "Alignment metadata absent from the capture is not inferred; source mesh completeness and texture fidelity are not certified.",
  },
  coverage: {
    publishedRooms: data.spaces.length,
    mappedRooms: mapped.filter((poi) => poi.kind === "room").length,
    publishedEquipment: data.equipment.length,
    mappedEquipment: mapped.filter((poi) => poi.kind === "equipment").length,
    missingRooms: missing.filter((poi) => poi.kind === "room").length,
    missingEquipment: missing.filter((poi) => poi.kind === "equipment").length,
    enabledSweeps: enabled.length,
    uniqueDestinationSweeps: destinations.length,
    expectedOrderedSweepPairs: destinations.length * (destinations.length - 1),
    guidedAmenities: stops.amenities.length,
    guidedEquipment: stops.equipment.length,
  },
  mapped,
  missing,
  guidedStops: stops,
  destinations,
  pairColumns: [
    "fromDestinationIndex",
    "toDestinationIndex",
    "headingCases",
    "maxDurationMs",
    "budgetMs",
    "connected",
    "fadeReasons",
  ],
  pairSets: {},
  plannerSummary: {},
  violations: [],
};
if (planCinematicJourney) {
  report.guidedJourneys = {};
  for (const [kind, itinerary] of Object.entries(tours)) {
    let sourceId = catalog.sdk.current?.id || catalog.sdk.pose?.sweep;
    let rotation = catalog.sdk.pose?.rotation;
    const journeys = [];
    for (const stop of itinerary) {
      const target = mapped.find((poi) => poi.id === stop.row.id);
      if (!target?.heading) continue;
      const plan = planCinematicJourney(
        sweeps,
        sourceId,
        target.sweepId,
        rotation,
        target.heading,
        { purpose: "tour", avoidMeshTravel: true },
      );
      let previous = lookup.get(sourceId);
      const changesCapture = previous?.id !== target.sweepId;
      if (
        changesCapture &&
        (plan.legs.length !== 1 ||
          plan.legs[0].transition !== "fade" ||
          plan.legs[0].transitionTimeMs !== 650)
      )
        report.violations.push({
          preset: kind,
          label: target.label,
          reason:
            "Guided location change is not one650ms final photographic fade",
        });
      for (const leg of plan.legs) {
        if (
          leg.transition === "fly" &&
          (!previous || distance(previous.position, leg.point.position) > 0.001)
        )
          report.violations.push({
            preset: kind,
            label: target.label,
            reason: "Guided preset flies between reconstructed positions",
          });
        previous = leg.point;
      }
      journeys.push({
        label: target.label,
        sweepId: target.sweepId,
        durationMs: plan.totalDurationMs,
        budgetMs: plan.budgetMs,
        shots: plan.legs.map((leg) => ({
          point: leg.point.id,
          transition: leg.transition,
          durationMs: leg.transitionTimeMs,
          reason: leg.reason,
        })),
      });
      sourceId = target.sweepId;
      rotation = plan.legs.at(-1)?.rotation || target.heading;
    }
    report.guidedJourneys[kind] = {
      stops: journeys,
      totalTravelMs: journeys.reduce(
        (total, journey) => total + journey.durationMs,
        0,
      ),
      stopsWithNativeFlight: journeys.filter((journey) =>
        journey.shots.some((shot) => shot.transition === "fly"),
      ).length,
    };
  }
  for (const purpose of ["poi", "tour"]) {
    const pairs = new Map();
    const distribution = {
      transitions: {},
      fadeReasons: {},
      journeysWithNativeFlight: 0,
      directFadeOnly: 0,
    };
    const durations = [];
    let poiPairs = 0,
      sameSweepPairs = 0,
      maxDurationMs = 0,
      instantChecks = 0;
    for (const from of mapped)
      for (const to of mapped) {
        if (from.id === to.id && from.kind === to.kind) continue;
        if (!from.heading || !to.heading) {
          report.violations.push({
            from: from.label,
            to: to.label,
            reason: "Cannot infer a valid heading",
          });
          continue;
        }
        poiPairs++;
        if (from.sweepId === to.sweepId) sameSweepPairs++;
        const plan = planCinematicJourney(
          sweeps,
          from.sweepId,
          to.sweepId,
          from.heading,
          to.heading,
          { purpose, avoidMeshTravel: true },
        );
        const errors = [];
        durations.push(plan.totalDurationMs);
        if (plan.legs.some((leg) => leg.transition === "fly"))
          distribution.journeysWithNativeFlight++;
        if (plan.legs.length === 1 && plan.legs[0].transition === "fade")
          distribution.directFadeOnly++;
        if (!plan.legs?.length) errors.push("No planned real destination");
        if (
          !Number.isFinite(plan.totalDurationMs) ||
          !Number.isFinite(plan.budgetMs) ||
          plan.totalDurationMs > plan.budgetMs + 1
        )
          errors.push("Duration exceeds the declared budget");
        const changesPoint = from.sweepId !== to.sweepId;
        if (
          changesPoint &&
          (plan.legs.length !== 1 ||
            plan.legs[0].transition !== "fade" ||
            plan.legs[0].transitionTimeMs !== 650)
        )
          errors.push(
            "Public location change is not one650ms direct photographic fade",
          );
        let previous = lookup.get(from.sweepId);
        let sum = 0;
        for (const leg of plan.legs || []) {
          distribution.transitions[leg.transition] =
            (distribution.transitions[leg.transition] || 0) + 1;
          if (leg.transition === "fade")
            distribution.fadeReasons[leg.reason] =
              (distribution.fadeReasons[leg.reason] || 0) + 1;
          const point = lookup.get(leg.point?.id);
          if (
            !point ||
            !finite(leg.point.position) ||
            distance(point.position, leg.point.position) > 0.001
          )
            errors.push("Leg invents or changes an SDK capture point");
          if (
            leg.transition === "fly" &&
            previous &&
            point &&
            previous.id !== point.id &&
            !(previous.neighbors || []).some(
              (id) => lookup.get(id)?.id === point.id,
            )
          )
            errors.push("Flight does not follow a directed SDK edge");
          if (
            leg.transition === "fly" &&
            previous &&
            point &&
            distance(previous.position, point.position) > 0.001
          )
            errors.push(
              "Public policy translates through reconstructed geometry",
            );
          if (!["fly", "fade", "instant"].includes(leg.transition))
            errors.push("Unknown transition");
          if (
            !Number.isFinite(leg.transitionTimeMs) ||
            leg.transitionTimeMs < 0
          )
            errors.push("Invalid leg duration");
          if (
            leg.rotation &&
            (!Number.isFinite(leg.rotation.x) ||
              !Number.isFinite(leg.rotation.y) ||
              Math.abs(leg.rotation.x) > 90)
          )
            errors.push("Invalid planned heading");
          sum += leg.transitionTimeMs || 0;
          previous = point;
        }
        if (Math.abs(sum - plan.totalDurationMs) > 2)
          errors.push("Declared duration differs from its legs");
        if (plan.legs?.at(-1)?.point.id !== to.sweepId)
          errors.push("Wrong final enabled sweep");
        const finalHeading = plan.legs?.at(-1)?.rotation;
        if (
          !finalHeading ||
          angleDistance(finalHeading.x, to.heading.x) > 0.001 ||
          angleDistance(finalHeading.y, to.heading.y) > 0.001
        )
          errors.push("Final authored/anchor direction was not preserved");
        if (errors.length)
          report.violations.push({
            from: from.label,
            to: to.label,
            purpose,
            reasons: [...new Set(errors)],
          });
        const key = `${from.sweepId}:${to.sweepId}`;
        const pair = pairs.get(key) || {
          from: destinationIndex.get(from.sweepId),
          to: destinationIndex.get(to.sweepId),
          cases: 0,
          duration: 0,
          budget: plan.budgetMs,
          connected: plan.connected,
          reasons: new Set(),
        };
        pair.cases++;
        pair.duration = Math.max(pair.duration, plan.totalDurationMs);
        pair.budget = Math.min(pair.budget, plan.budgetMs);
        for (const leg of plan.legs || [])
          if (leg.transition === "fade") pair.reasons.add(leg.reason || "fade");
        pairs.set(key, pair);
        maxDurationMs = Math.max(maxDurationMs, plan.totalDurationMs);
        const reduced = planCinematicJourney(
          sweeps,
          from.sweepId,
          to.sweepId,
          from.heading,
          to.heading,
          { purpose, reducedMotion: true, avoidMeshTravel: true },
        );
        instantChecks++;
        if (
          reduced.legs.length !== 1 ||
          reduced.legs[0].transition !== "instant" ||
          reduced.totalDurationMs !== 0
        )
          report.violations.push({
            from: from.label,
            to: to.label,
            reason: "Reduced motion is not a single immediate destination",
          });
      }
    const resultPairs = [...pairs.values()]
      .filter((pair) => pair.from !== pair.to)
      .map((pair) => [
        pair.from,
        pair.to,
        pair.cases,
        Math.round(pair.duration),
        Math.round(pair.budget),
        pair.connected,
        [...pair.reasons],
      ]);
    report.pairSets[purpose] = resultPairs;
    durations.sort((a, b) => a - b);
    report.plannerSummary[purpose] = {
      poiPairs,
      sameSweepPairs,
      uniqueSweepPairs: resultPairs.length,
      reducedMotionChecks: instantChecks,
      maxDurationMs,
      fadePairs: resultPairs.filter((pair) => pair[6].length).length,
      medianDurationMs: durations[Math.floor(durations.length / 2)],
      ...distribution,
    };
    if (resultPairs.length !== report.coverage.expectedOrderedSweepPairs)
      report.violations.push({
        purpose,
        reason: "Not every ordered destination pair was evaluated",
      });
  }
}
report.riskyAngles = mapped
  .filter(
    (poi) =>
      !poi.heading ||
      Math.abs(poi.heading.x) > 35 ||
      Math.abs(poi.heading.y) > 165,
  )
  .map((poi) => ({
    label: poi.label,
    heading: poi.heading,
    anchorDistance: poi.anchorDistance,
  }));
report.plannerUnchanged =
  !plannerHash ||
  plannerHash ===
    createHash("sha256").update(readFileSync(plannerFile)).digest("hex");
report.passed =
  report.plannerAvailable &&
  report.plannerUnchanged &&
  report.violations.length === 0;
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify({
    output,
    passed: report.passed,
    plannerAvailable: report.plannerAvailable,
    coverage: report.coverage,
    planner: report.plannerSummary,
    violations: report.violations.slice(0, 6),
  }),
);
process.exitCode = report.passed ? 0 : report.plannerAvailable ? 1 : 2;
