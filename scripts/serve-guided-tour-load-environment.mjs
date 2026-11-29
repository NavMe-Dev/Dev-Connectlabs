import { startGuidedTourLoadEnvironment } from "./lib/guided-tour-load-environment.mjs";

// Disposable local companion for the prepared k6 scenarios. No credentials or
// remote URL are accepted. The environment is destroyed when this process ends.
const environment = await startGuidedTourLoadEnvironment();
console.log(
  JSON.stringify({
    isolated_load_environment: true,
    baseUrl: environment.origin,
    health: `${environment.origin}/health`,
    manifest: `${environment.origin}/manifest`,
    providerGeneration: false,
  }),
);
await new Promise((resolve) => {
  process.once("SIGINT", resolve);
  process.once("SIGTERM", resolve);
});
await environment.close();
