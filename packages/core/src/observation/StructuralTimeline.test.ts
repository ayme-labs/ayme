import { describe, expect, it } from "vitest";
import { VisitIdSchema } from "./Visit";
import type { VisitId } from "./Visit";
import {
  MonotonicTimeMsSchema,
  type MonotonicTimeMs,
} from "../capture/MonotonicTimeMs";
import { PageIdSchema, type PageId } from "../capture/PageId";
import { StructuralTimeline } from "./StructuralTimeline";

const PAGE: PageId = PageIdSchema.parse("page@test");

function at(value: number): MonotonicTimeMs {
  return MonotonicTimeMsSchema.parse(value);
}

function visit(n: number): VisitId {
  return VisitIdSchema.parse(`visit_${n}`);
}

describe("StructuralTimeline", () => {
  it("latest navigation URL for page follows the most recent navigation entry", () => {
    const timeline = new StructuralTimeline();
    expect(timeline.latestNavigationUrlForPage(PAGE)).toBeNull();

    timeline.recordNavigation({
      kind: "navigation",
      at: at(0),
      pageId: PAGE,
      fromUrl: null,
      toUrl: "https://example.test/",
      cause: "initial",
      startedVisitId: visit(1),
    });
    expect(timeline.latestNavigationUrlForPage(PAGE)).toBe(
      "https://example.test/"
    );

    timeline.recordNavigation({
      kind: "navigation",
      at: at(5),
      pageId: PAGE,
      fromUrl: "https://example.test/",
      toUrl: "https://example.test/#section",
      cause: "navigate",
    });
    expect(timeline.latestNavigationUrlForPage(PAGE)).toBe(
      "https://example.test/#section"
    );
  });
});
