import { spawnSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Only file paths go into launchd. Server credentials stay in a mode-600,
// gitignored environment file read by Node when the worker starts.
const label = "com.connectlabs.narration-worker";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};
if (args.includes("--help")) {
  console.log(
    "node scripts/install-local-narration-agent.mjs --env-file /absolute/private/worker.env [--install]\n" +
      "Without --install, prepares and validates a secret-free plist in .cache/local-narration/launchd.\n" +
      "--install also installs the current-user login agent and starts the worker. No paid service is created.",
  );
  process.exit(0);
}
if (process.platform !== "darwin")
  throw new Error("This supervisor is for the existing macOS Chatterbox host.");
const environmentFile = option("--env-file");
if (!environmentFile || !path.isAbsolute(environmentFile))
  throw new Error(
    "Provide an absolute path to the server-only worker environment file.",
  );
const environmentStat = await stat(environmentFile);
if (!environmentStat.isFile() || (environmentStat.mode & 0o077) !== 0)
  throw new Error(
    "The worker environment file must be a regular file accessible only to its owner (mode 600).",
  );
// Node parses this file itself. Never source it through a shell or embed its
// values in a launchd plist, process argument, or log.
await readFile(environmentFile);
const directory = path.join(root, ".cache/local-narration/launchd");
await mkdir(directory, { recursive: true, mode: 0o700 });
await chmod(directory, 0o700);
const escaped = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
const workerArgs = [
  process.execPath,
  `--env-file=${environmentFile}`,
  path.join(root, "scripts/run-local-narration-worker.mjs"),
  "--remote",
  "--worker-only",
];
const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array>${workerArgs.map((value) => `<string>${escaped(value)}</string>`).join("")}</array>
  <key>WorkingDirectory</key><string>${escaped(root)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${escaped(path.join(directory, "worker.stdout.log"))}</string>
  <key>StandardErrorPath</key><string>${escaped(path.join(directory, "worker.stderr.log"))}</string>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>${escaped(path.dirname(process.execPath))}:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>HF_HUB_OFFLINE</key><string>1</string>
    <key>HF_DATASETS_OFFLINE</key><string>1</string>
    <key>HF_HUB_DISABLE_TELEMETRY</key><string>1</string>
  </dict>
</dict></plist>
`;
const preparedFile = path.join(directory, `${label}.plist`);
await writeFile(preparedFile, plist, { mode: 0o600 });
await chmod(preparedFile, 0o600);
const validation = spawnSync("/usr/bin/plutil", ["-lint", preparedFile], {
  encoding: "utf8",
});
if (validation.status !== 0)
  throw new Error(
    "The generated worker launchd configuration failed validation.",
  );
if (!args.includes("--install")) {
  console.log(
    JSON.stringify({
      preparedFile,
      installed: false,
      credentialsEmbedded: false,
    }),
  );
  process.exit(0);
}
const launchDirectory = path.join(homedir(), "Library/LaunchAgents");
await mkdir(launchDirectory, { recursive: true });
const installedFile = path.join(launchDirectory, `${label}.plist`);
await writeFile(installedFile, plist, { mode: 0o600 });
await chmod(installedFile, 0o600);
const domain = `gui/${process.getuid()}`;
// Replace only our own agent; bootout may return nonzero when not yet loaded.
spawnSync("/bin/launchctl", ["bootout", `${domain}/${label}`], {
  encoding: "utf8",
});
for (const command of [
  ["bootstrap", domain, installedFile],
  ["kickstart", `${domain}/${label}`],
]) {
  const result = spawnSync("/bin/launchctl", command, { encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(
      `launchctl ${command[0]} failed; inspect the current user's launchd session before retrying.`,
    );
}
console.log(
  JSON.stringify({
    installedFile,
    label,
    installed: true,
    restartOnExit: true,
    restartOnLogin: true,
    credentialsEmbedded: false,
  }),
);
