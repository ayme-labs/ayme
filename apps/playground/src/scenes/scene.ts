// SPIKE: what the URL asks of the scenes page.
//   ?scene=modal|library|overlay|footer|menu, or 1 to 5 in that order
//   &reach=marks   skip the hit test, keep the page's own marks; none skips both
//   &pom=guarded   the Page Objects with a guard on the class
//   &host=off      no Inspector and no ayme in the page, for a Session
export const scenes = [
  "modal",
  "library",
  "overlay",
  "footer",
  "menu",
] as const;
export type Scene = (typeof scenes)[number];

const query = new URLSearchParams(location.search);
const asked = query.get("scene");

export const scene =
  scenes.find((name) => name === asked) ?? scenes[Number(asked) - 1];
export const guarded = query.get("pom") === "guarded";
export const hosted = query.get("host") !== "off";

const reach = query.get("reach");
if (reach) (globalThis as { AYME_REACH?: string }).AYME_REACH = reach;
