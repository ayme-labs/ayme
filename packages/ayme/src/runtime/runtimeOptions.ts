import type { AymeOptions } from "./runtime";

/**
 * What the `inspector` option turns on: whether the Inspector mounts in the
 * page, and whether the session asks for Demo Mode.
 */
export function inspectorSetting({ inspector }: AymeOptions): {
  on: boolean;
  demo: boolean;
} {
  if (!inspector) return { on: false, demo: false };
  return { on: true, demo: inspector !== true && inspector.demo === true };
}
