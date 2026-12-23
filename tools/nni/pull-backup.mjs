// Read an already completed snapshot over OpenSSH. No exposed backup port or VPS write.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pipeline } from "node:stream/promises";

const items = ["db.dump", "storage.tar"];
const repo = fileURLToPath(new URL("../../", import.meta.url));

export function sshReader({ host, port = "22", key, container }) {
  if (!/^(?:[a-zA-Z0-9_][a-zA-Z0-9_-]*@)?[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(host || "")
      || !/^[0-9]{1,5}$/.test(port) || +port < 1 || +port > 65535
      || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(container || "") || (key && !isAbsolute(key)))
    throw Error("Check NNI_SSH_HOST, NNI_SSH_PORT, NNI_BACKUP_CONTAINER and optional absolute NNI_SSH_KEY.");
  const args = ["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30", "-o", "ServerAliveCountMax=3", "-p", port];
  if (key) args.push("-o", "IdentitiesOnly=yes", "-i", key);
  return async function* read(id, item) {
    if (id !== undefined && (!/^\d{8}T\d{6}Z$/.test(id) || ![...items, "SHA256SUMS"].includes(item)))
      throw Error("Invalid snapshot request.");
    const cmd = id ? ["cat", "/backups/" + id + "/" + item] : ["sh", "/ops/backup.sh", "health"];
    const child = spawn("ssh", [...args, host, "docker", "exec", container, ...cmd],
      { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
    const done = new Promise(resolve => {
      child.once("error", () => resolve(false));
      child.once("close", status => resolve(status === 0));
    });
    try {
      yield* child.stdout;
      if (!await done) throw Error("SSH transfer failed.");
    } finally {
      if (child.exitCode === null) child.kill();
    }
  };
}

async function smallText(stream) {
  let data = "";
  for await (const chunk of stream) {
    data += chunk.toString();
    if (data.length > 1024) throw Error("Unexpected remote output.");
  }
  return data.trim();
}

async function verify(dir, manifest) {
  for (const file of items) {
    const path = join(dir, file);
    const stat = await lstat(path);
    if (!stat.isFile() || !stat.size) throw Error("Missing or empty " + file);
    const hash = createHash("sha256");
    for await (const part of createReadStream(path)) hash.update(part);
    if (!manifest.includes(hash.digest("hex") + "  " + file)) throw Error("Checksum mismatch for " + file);
  }
}

export async function pull(root, read) {
  const path = root && relative(repo, root);
  if (!root || !isAbsolute(root) || !(path === ".." || path.startsWith(".." + sep) || isAbsolute(path)))
    throw Error("Set NNI_BACKUP_DIR to a private absolute path outside this repository.");
  const id = await smallText(read());
  if (!/^\d{8}T\d{6}Z$/.test(id)) throw Error("Invalid snapshot ID.");
  const manifest = await smallText(read(id, "SHA256SUMS"));
  if (!/^[a-f0-9]{64}  db\.dump\n[a-f0-9]{64}  storage\.tar$/.test(manifest)) throw Error("Unexpected manifest.");
  const target = join(root, id);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const existing = await lstat(target).catch(e => { if (e.code !== "ENOENT") throw e; });
  if (existing) {
    if (!existing.isDirectory() || (await readFile(join(target, "SHA256SUMS"), "utf8")).trim() !== manifest)
      throw Error("Refusing to replace an existing snapshot.");
    await verify(target, manifest);
    return { id, status: "already verified" };
  }
  const temp = await mkdtemp(join(root, "." + id + ".pending-"));
  try {
    for (const item of items)
      await pipeline(read(id, item), createWriteStream(join(temp, item), { flags: "wx", mode: 0o600 }));
    await verify(temp, manifest);
    await writeFile(join(temp, "SHA256SUMS"), manifest + "\n", { flag: "wx", mode: 0o600 });
    await rename(temp, target);
    return { id, status: "copied and verified" };
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const env = process.env;
  try {
    const result = await pull(env.NNI_BACKUP_DIR, sshReader({ host: env.NNI_SSH_HOST, port: env.NNI_SSH_PORT,
      key: env.NNI_SSH_KEY, container: env.NNI_BACKUP_CONTAINER }));
    console.log(result.id, result.status);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
