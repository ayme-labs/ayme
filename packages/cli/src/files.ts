// Where the build puts the files that are not code, apart from the modules
// that use them: finding them loads neither the Recorder nor a Session.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The folder of the recorder window's built files: the build puts them in a
 * `window` folder beside the command's own file, so that the packed package
 * carries the window and needs nothing resolved where it is installed.
 */
export const windowFolder = (commandFile: string): string =>
  join(dirname(fileURLToPath(commandFile)), "window");

/** The in-page toolbar's built script, which the build puts in a `toolbar`
 * folder beside the command's own file, as it does the window. */
export const toolbarScript = (commandFile: string): string =>
  join(dirname(fileURLToPath(commandFile)), "toolbar", "toolbar.js");

/** The window's script for an Agent App's chat, which the build puts in an
 * `agent-app` folder beside the command's own file, as it does the window. */
export const agentAppScript = (commandFile: string): string =>
  join(dirname(fileURLToPath(commandFile)), "agent-app", "agentApp.js");
