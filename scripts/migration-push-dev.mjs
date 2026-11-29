import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const line = readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).find((item) => item.startsWith("DEV_DB_URL="));
if (!line) throw new Error("Missing DEV_DB_URL");
const url = new URL(line.slice("DEV_DB_URL=".length).trim().replace(/^['"]|['"]$/g, ""));
if (!url.username.includes("ussfjlncodrbnwcwjrnc"))
  throw new Error("DEV project reference mismatch");
const password = decodeURIComponent(url.password);
url.password = "";
const child = spawn("node_modules/.bin/supabase", [
  "db", "push", `--remote=${url.toString()}`, "--skip-vault", "--yes",
], { env: { ...process.env, PGPASSWORD: password }, stdio: ["ignore", "pipe", "pipe"] });

for (const stream of [child.stdout, child.stderr]) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const match = line.match(/Applying migration (\d+_[\w]+\.sql)/);
      if (match) console.log(`Applying ${match[1]}`);
      else if (/^ERROR:|^Error:/.test(line)) console.log("Migration command reported an error; inspect DEV migration history before retrying.");
    }
  });
}
child.on("close", (code, signal) => {
  console.log(JSON.stringify({ target: "ussfjlncodrbnwcwjrnc", exit_code: code, signal }));
  process.exitCode = code || (signal ? 1 : 0);
});
