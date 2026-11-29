import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Render's preferred SPA fallback is the rewrite in render.yaml. These static
// entrypoints also make every known client route refreshable when an existing
// Dashboard-managed service has not imported that Blueprint configuration.
const routes = [
  "experience",
  "kiosk",
  "publishing",
  "editor",
  "admin",
  "overview",
  "analytics",
  "client-access",
  "user-management",
  "sections",
  "buildings",
  "floors",
  "scans",
  "spaces",
  "companies",
  "settings",
  "master-data",
  "auth/recovery",
];

const output = resolve("dist");
const entrypoint = resolve(output, "index.html");

// Discover the public route's exact hashed dependencies from this build.
// Preload only static imports: viewer, admin, maps, and other deferred features
// still load through their existing lazy paths. Hints never execute modules.
const manifest = JSON.parse(
  await readFile(resolve(output, ".vite/manifest.json"), "utf8"),
);
const seen = new Set();
const resources = new Map();
function collect(key) {
  if (seen.has(key)) return;
  seen.add(key);
  const chunk = manifest[key];
  if (!chunk) throw new Error(`Missing startup manifest entry: ${key}`);
  resources.set(chunk.file, "modulepreload");
  for (const css of chunk.css || []) resources.set(css, "preload");
  for (const dependency of chunk.imports || []) collect(dependency);
}
collect("src/components/PublicExperience.tsx");
const html = await readFile(entrypoint, "utf8");
const preloadResources = [...resources].filter(
  ([file]) =>
    !html.includes(`href="/${file}"`) && !html.includes(`src="/${file}"`),
);
const hints = `<script>
(() => {
  const path = "/" + location.pathname.split("/").filter(Boolean).join("/");
  if (path !== "/" && path !== "/experience" && path !== "/kiosk") return;
  for (const [file, rel] of ${JSON.stringify(preloadResources)}) {
    const href = "/" + file;
    if (document.querySelector('link[href="' + href + '"]')) continue;
    const link = document.createElement("link");
    link.rel = rel;
    link.href = href;
    link.crossOrigin = "anonymous";
    if (rel === "preload") link.as = "style";
    document.head.appendChild(link);
  }
})();
</script>`;
await writeFile(
  entrypoint,
  html.replace(/(<meta charset="UTF-8"\s*\/?>)/, "$1\n" + hints),
);

await Promise.all(
  routes.map(async (route) => {
    const directory = resolve(output, route);
    await mkdir(directory, { recursive: true });
    await copyFile(entrypoint, resolve(directory, "index.html"));
  }),
);

// Render serves a custom 404 document when no rewrite matches. Loading the SPA
// there preserves the requested URL so BrowserRouter can resolve it safely.
await copyFile(entrypoint, resolve(output, "404.html"));
