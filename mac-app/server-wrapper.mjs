// Wrapper around Next.js standalone server.js that guarantees immediate port
// release when the parent macOS .app exits (including force-quit / SIGKILL).
import { pathToFileURL } from "node:url";
import path from "node:path";

const parentPid = Number(process.env.PARENT_PID || "0");
let shuttingDown = false;

function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[workbench-server] shutting down (${reason})`);
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Parent holds a pipe to our stdin; the OS closes it immediately even on SIGKILL.
process.stdin.resume();
process.stdin.on("end", () => shutdown("stdin-end"));
process.stdin.on("close", () => shutdown("stdin-close"));

if (parentPid > 1) {
  const timer = setInterval(() => {
    try {
      process.kill(parentPid, 0);
    } catch {
      shutdown("parent-exited");
    }
  }, 1500);
  timer.unref();
}

const serverEntry = path.resolve(process.cwd(), "server.js");
await import(pathToFileURL(serverEntry).href);
