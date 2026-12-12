// #1491: one private record per project and host session. The prompt hook can publish or revoke it while another
// process holds the journal's SQLite write lock. Rename publishes a complete record to the MCP process.
import { dirname, join } from "node:path";
import type { ProjectContext } from "../contracts/types.ts";

const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");

function recordFile(project: ProjectContext, sessionId: string): string {
  const { createHash } = process.getBuiltinModule("node:crypto") as typeof import("node:crypto");
  return join(project.projectDir, "claude-scratchpads", createHash("sha256").update(sessionId).digest("hex"));
}

function privateRecordDir(dir: string, uid: number): boolean {
  const st = fs.lstatSync(dir, { throwIfNoEntry: false });
  return st !== undefined && st.isDirectory() && st.uid === uid && (st.mode & 0o077) === 0;
}

function readRecord(file: string, uid: number): string | null {
  try {
    if (!privateRecordDir(dirname(file), uid)) return null;
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st === undefined || !st.isFile() || st.uid !== uid || (st.mode & 0o077) !== 0) return null;
    return fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

export function readClaudeScratchpad(project: ProjectContext, sessionId: string): string | null {
  const uid = process.getuid?.();
  return uid === undefined || sessionId === "" ? null : readRecord(recordFile(project, sessionId), uid);
}

export function recordClaudeScratchpad(project: ProjectContext, sessionId: string, path: string | undefined): void {
  const uid = process.getuid?.();
  if (uid === undefined || sessionId === "") return;
  const file = recordFile(project, sessionId);
  if (path === undefined) {
    if (privateRecordDir(dirname(file), uid)) fs.rmSync(file, { force: true });
    return;
  }
  if (readRecord(file, uid) === path) return;
  fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  if (!privateRecordDir(dirname(file), uid)) return;
  const { randomUUID } = process.getBuiltinModule("node:crypto") as typeof import("node:crypto");
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    fs.writeFileSync(temp, path, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}
