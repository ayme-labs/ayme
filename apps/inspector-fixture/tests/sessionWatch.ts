import { rmSync } from "node:fs";

import { processesNaming } from "@ayme-dev/cli/testing";

// Run by Node itself, with its types stripped, as the watcher of one test
// Session (session.ts): it ends what is left of the Session, and removes its
// folder, once the process that started it lets go of the IPC channel
// between them, by ending it on purpose or by dying, however it dies.

const folder = process.argv[2]!;

process.on("disconnect", () => {
  for (const pid of processesNaming(folder))
    if (pid !== process.pid)
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Already gone.
      }
  rmSync(folder, { recursive: true, force: true });
  process.exit(0);
});
