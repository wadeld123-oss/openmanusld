// A developer's build for wiring a self-hosted place end to end, without touching the shipping app, its data, its saved
// places, its single-instance lock, the official "openmausbot" protocol or the auto-updater.
//
//   node scripts/dev-win-desktop.mjs                 # run unpacked: `electron .`, defaults below
//   node scripts/dev-win-desktop.mjs --package       # build a real Windows no-install package (win-unpacked dir)
//
//   OMB_DATA_DIR=... OMB_DESKTOP_PORT=28799 \
//     OMB_PLACES_MAC='{"origin":"http://192.168.8.13:8899","name":"Mac mini"}' \
//     node scripts/dev-win-desktop.mjs
//
// What it isolates, in the unpacked run:
//   - its own Node server data:      OMB_DATA_DIR   (defaults to checkout/.dev/data, never ~/.openmausbot)
//   - its own Electron userData:     OMB_USER_DATA_DIR -> app.setPath("userData") (defaults to checkout/.dev/user-data)
//   - its own single-instance lock:  OMB_APP_NAME -> app.setName() + the separate userData above
//   - its own Windows identity:      OMB_APP_ID -> app.setAppUserModelId() (its own taskbar group, notifications)
//   - its own page port:             OMB_DESKTOP_PORT -> tries that port alone, not the shipping 8799/18799/28799
//
// What the packaged build adds: the same isolation holds even when app.isPackaged is true, because the package carries a
// distinct product name ("OpenMausBot Dev") and appId, and main treats that name as an isolated developer's build — so a
// double-clicked portable build uses its own %APPDATA%/OpenMausBot Dev data directory, its own single-instance lock and
// Windows identity, registers no official protocol and never checks for updates. It is a no-install directory (win target
// "dir"), never an installer, and its output goes to release/dev-win-desktop, beside — never into — the shipping release/.
//
// The defaults point beside the checkout, never at ~/.openmausbot. Node 24+ runs the unpacked entry on either platform;
// packaging a Windows build is best done on Windows (the native dist-native/win32-x64 extras are Windows binaries).
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const devHome = process.env.OMB_DEV_HOME || path.join(root, ".dev");
const dataDir = process.env.OMB_DATA_DIR || path.join(devHome, "data");
const userDataDir = process.env.OMB_USER_DATA_DIR || path.join(devHome, "user-data");
const appName = process.env.OMB_APP_NAME || "OpenMausBot Dev";
const appId = process.env.OMB_APP_ID || "com.openmausbot.app.dev";
const devPort = process.env.OMB_DESKTOP_PORT || "28799";

const packaged = process.argv.includes("--package");

// The packaged build's own identity and output, hard-coded here so a double-clicked build is isolated with no further
// environment, and so its artifacts land beside the shipping release/ rather than inside it.
const DEV_PRODUCT_NAME = "OpenMausBot Dev";
const DEV_APP_ID = "com.openmausbot.app.dev";
const DEV_OUTPUT_DIR = path.join(root, "release", "dev-win-desktop");

if (packaged) {
  // The build must have run first: package:prepare (dist/ui + dist-server + dist-companion + dist-native) and, on Windows,
  // build:cua:win (dist-native/cua-win32-x64). Missing native extras fail the after-pack check with a clear ENOENT.
  const builder = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "electron-builder.cmd" : "electron-builder");
  mkdirSync(DEV_OUTPUT_DIR, { recursive: true });
  // win target "dir" = a no-install unpacked directory. -c overrides keep the DEV identity and its own output, so the
  // shipping nsis/zip artifacts and their appId/productName are untouched. No publish, no signing, no updater metadata.
  const args = [
    "--win", "dir", "--x64", "--publish", "never",
    "--config.productName", DEV_PRODUCT_NAME,
    "--config.appId", DEV_APP_ID,
    "--config.extraMetadata.name", "openmausbot-dev",
    "--config.directories.output", DEV_OUTPUT_DIR,
  ];
  const run = spawnSync(builder, args, { cwd: root, stdio: "inherit", env: process.env });
  if (run.error) {
    console.error(`[dev-win-desktop] packaging failed: ${run.error.message}`);
    process.exit(1);
  }
  if (run.status !== 0) {
    console.error(`[dev-win-desktop] electron-builder exited ${run.status}`);
    process.exit(run.status ?? 1);
  }
  // A self-contained deliverable beside the unpacked dir: one zip the person can carry to Windows and unzip-to-run, and a
  // separate .sha256 so the copy can be verified before it is trusted. Both are derived, never hand-written.
  const unpacked = path.join(DEV_OUTPUT_DIR, "win-unpacked");
  if (!existsSync(unpacked)) {
    console.error(`[dev-win-desktop] electron-builder reported success but ${unpacked} is missing`);
    process.exit(1);
  }
  const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const zipName = `OpenMausBot-${version}-win32-x64-dev.zip`;
  const zipPath = path.join(DEV_OUTPUT_DIR, zipName);
  const zip = spawnSync(
    process.platform === "win32" ? "powershell" : "zip",
    process.platform === "win32"
      ? ["-NoProfile", "-Command", `Compress-Archive -Path '${unpacked}\\*' -DestinationPath '${zipPath}' -Force`]
      : ["-r", "-q", zipPath, path.basename(unpacked)],
    { cwd: DEV_OUTPUT_DIR, stdio: "inherit" },
  );
  if (zip.status !== 0 || !existsSync(zipPath)) {
    console.error(`[dev-win-desktop] zipping ${unpacked} failed (${zip.error?.message ?? `exit ${zip.status}`})`);
    process.exit(zip.status ?? 1);
  }
  const digest = createHash("sha256").update(readFileSync(zipPath)).digest("hex");
  writeFileSync(`${zipPath}.sha256`, `${digest}  ${zipName}\n`);
  console.log(`[dev-win-desktop] packaged dev build: ${zipPath} (${zipPath}.sha256)`);
  process.exit(0);
} else {
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(userDataDir, { recursive: true });
  const electron = process.platform === "win32" ? "electron.cmd" : "electron";
  const child = spawn(electron, [".", `--user-data-dir=${userDataDir}`], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      OMB_DATA_DIR: dataDir,
      OMB_USER_DATA_DIR: userDataDir,
      OMB_APP_NAME: appName,
      OMB_APP_ID: appId,
      OMB_DESKTOP_PORT: devPort,
      OMB_DEV_ISOLATED: "1",
    },
  });
  child.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 0);
  });
}
