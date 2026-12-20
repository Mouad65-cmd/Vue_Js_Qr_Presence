/**
 * Télécharge la version figée de PocketBase (v0.40.6) dans pb_bin/ selon l'OS.
 * Permet de reproduire l'environnement depuis un clone neuf sans stocker le binaire dans Git.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const PB_VERSION = "0.40.6";
const BIN_DIR = path.resolve("pb_bin");

const isWin = process.platform === "win32";
const arch = process.arch === "arm64" ? "arm64" : "amd64";
const osName = isWin ? "windows" : process.platform === "darwin" ? "darwin" : "linux";
const targetBin = path.join(BIN_DIR, isWin ? "pocketbase.exe" : "pocketbase");

if (fs.existsSync(targetBin)) {
  console.log(`PocketBase v${PB_VERSION} déjà présent dans ${targetBin}`);
  process.exit(0);
}

fs.mkdirSync(BIN_DIR, { recursive: true });
const asset = `pocketbase_${PB_VERSION}_${osName}_${arch}.zip`;
const url = `https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/${asset}`;
const zipPath = path.join(BIN_DIR, asset);

console.log(`Téléchargement de ${url}...`);
const res = await fetch(url);
if (!res.ok) {
  throw new Error(`Échec du téléchargement (${res.status} ${res.statusText})`);
}
const buf = Buffer.from(await res.arrayBuffer());
fs.writeFileSync(zipPath, buf);

if (isWin) {
  execFileSync("powershell", [
    "-NoProfile",
    "-Command",
    `Expand-Archive -Path '${zipPath}' -DestinationPath '${BIN_DIR}' -Force`,
  ]);
} else {
  execFileSync("unzip", ["-o", zipPath, "-d", BIN_DIR]);
  fs.chmodSync(targetBin, 0o755);
}
fs.unlinkSync(zipPath);
console.log(`PocketBase v${PB_VERSION} installé dans ${targetBin}`);
