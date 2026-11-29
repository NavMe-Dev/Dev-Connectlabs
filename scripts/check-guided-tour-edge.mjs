import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

// Check Deno entrypoints against the pinned SDK and platform declarations.
// No deployment, credentials, providers, or downloaded dependencies.
const root = resolve(import.meta.dirname, "..");
const directory = await mkdtemp(join(tmpdir(), "connectlabs-edge-check-"));
try {
  const environment = join(directory, "environment.d.ts");
  await writeFile(
    environment,
    `declare namespace Deno {
    namespace env { function get(name:string):string|undefined; }
    function serve(handler:(request:Request)=>Response|Promise<Response>):void;
  }`,
  );
  const config = join(directory, "tsconfig.json");
  await writeFile(
    config,
    JSON.stringify({
      files: [
        environment,
        resolve(root, "supabase/functions/guided-tour-generation/index.ts"),
        resolve(root, "supabase/functions/guided-tour-media/index.ts"),
        resolve(
          root,
          "supabase/functions/guided-tour-generation-worker/index.ts",
        ),
      ],
      compilerOptions: {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        allowImportingTsExtensions: true,
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2022", "DOM"],
        types: [],
        paths: {
          "npm:postgres@4.1.1": [
            resolve(root, "node_modules/postgres/types/index.d.ts"),
          ],
          "npm:@supabase/supabase-js@2.119.0": [
            resolve(
              root,
              "node_modules/@supabase/supabase-js/dist/index.d.mts",
            ),
          ],
          "jsr:@supabase/functions-js/edge-runtime.d.ts": [
            resolve(
              root,
              "node_modules/@supabase/functions-js/src/edge-runtime.d.ts",
            ),
          ],
        },
      },
    }),
  );
  const result = spawnSync(
    resolve(root, "node_modules/.bin/tsc"),
    ["--project", config],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status || 0;
  if (result.status === 0)
    console.log(
      "Guided-tour media and generation Edge entrypoints: strict type check passed.",
    );
} finally {
  await rm(directory, { recursive: true, force: true });
}
