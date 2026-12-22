// SPIKE (one window), do not merge.

/** The package file of a saved recording, and its last three parts for a
 * row to show: the whole path starts at the person's home folder, which is
 * long and says nothing the folder's own name does not. */
export function savedFile(folder: string): { file: string; short: string } {
  const file = `${folder}/package.yaml`;
  const parts = file.split(/[/\\]/);
  return {
    file,
    short: parts.length > 3 ? `…/${parts.slice(-3).join("/")}` : file,
  };
}
