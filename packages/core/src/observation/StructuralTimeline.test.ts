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
const OTHER_PAGE: PageId = PageIdSchema.parse("other-page@test");

function at(value: number): MonotonicTimeMs {
  return MonotonicTimeMsSchema.parse(value);
}

function visit(n: number): VisitId {
  return VisitIdSchema.parse(`visit_${n}`);
}

describe("StructuralTimeline", () => {
  describe("derived visits (Milestone 4A)", () => {
    it("opening navigation yields one visit read model with the opening URL", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });

      expect(timeline.visits()).toEqual([
        { id: visit(1), pageId: PAGE, urls: ["https://example.test/"] },
      ]);
    });

    it("hash-only navigation appends a URL to the same derived visit", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(5),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/#section",
        cause: "navigate",
      });

      expect(timeline.visits()[0]?.urls).toEqual([
        "https://example.test/",
        "https://example.test/#section",
      ]);
    });

    it("normal navigation opens the next visit", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(10),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/cart",
        cause: "navigate",
        startedVisitId: visit(2),
      });

      expect(timeline.visits()).toHaveLength(2);
      expect(timeline.visits()[1]?.urls).toEqual(["https://example.test/cart"]);
    });

    it("current visit for page follows the latest visit-opening navigation", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(10),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/cart",
        cause: "navigate",
        startedVisitId: visit(2),
      });

      expect(timeline.currentVisitIdForPage(PAGE)).toBe(visit(2));
    });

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

    it("preserves unique URL behavior within a visit window", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(5),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/#section",
        cause: "navigate",
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(6),
        pageId: PAGE,
        fromUrl: "https://example.test/#section",
        toUrl: "https://example.test/#section",
        cause: "navigate",
      });

      expect(timeline.visits()[0]?.urls).toEqual([
        "https://example.test/",
        "https://example.test/#section",
      ]);
    });

    it("normalized duplicate navigation is absent from visit URLs and does not open a new visit", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "initial",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(5),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/#section",
        cause: "navigate",
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(6),
        pageId: PAGE,
        fromUrl: "https://example.test/#section",
        toUrl: "https://example.test/#section",
        cause: "navigate",
      });

      expect(timeline.visits()).toHaveLength(1);
      expect(timeline.currentVisitIdForPage(PAGE)).toBe(visit(1));
      expect(timeline.visits()[0]?.urls).toEqual([
        "https://example.test/",
        "https://example.test/#section",
      ]);
    });

    it("keeps a page's hash navigation in its own visit while another page opens visits in between", () => {
      const timeline = new StructuralTimeline();
      timeline.recordNavigation({
        kind: "navigation",
        at: at(0),
        pageId: PAGE,
        fromUrl: null,
        toUrl: "https://example.test/",
        cause: "openPage",
        startedVisitId: visit(1),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(5),
        pageId: OTHER_PAGE,
        fromUrl: null,
        toUrl: "https://other.test/",
        cause: "openPage",
        startedVisitId: visit(2),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(12),
        pageId: OTHER_PAGE,
        fromUrl: "https://other.test/",
        toUrl: "https://other.test/results",
        cause: "openPage",
        startedVisitId: visit(3),
      });
      timeline.recordNavigation({
        kind: "navigation",
        at: at(25),
        pageId: PAGE,
        fromUrl: "https://example.test/",
        toUrl: "https://example.test/#details",
        cause: "navigate",
      });

      expect(
        timeline.visits().find((candidate) => candidate.id === visit(1))?.urls
      ).toEqual(["https://example.test/", "https://example.test/#details"]);
    });
  });
});
