import { isJsonValue, type ActionOutcome, type Capture } from "../../shared";
import type { ActionResult } from "../domain/actionResult";
import { structureCapture, treeRefAllocator } from "../domain/capturedPage";
import {
  renderPageState,
  type PageCapture,
  type PageStateLook,
} from "../domain/structuralPageState";

/**
 * The Page State Session's port: a capture of the page as it is now, as
 * plain data from the document's in-page module, whose refs, synthetic ones
 * included, are the document's own, whoever captures.
 */
export type CapturePage = (
  keep?: readonly string[],
  ready?: () => Promise<void>
) => Promise<Capture>;

/** What a reader of a capture asks of it besides its tree. */
export type CaptureAsk = {
  /**
   * The refs of elements the capture keeps as nodes of their own, such as
   * a Page Object's declared span of text.
   */
  keep?: readonly string[];
  /**
   * Resolves when the capture may begin. It is awaited after what the
   * capture needs is gathered, right before the page is read.
   */
  ready?: () => Promise<void>;
};

/**
 * The Page State Session's port for its actions: `begin` arms the watch for
 * a full load, and its `perform` runs the action and waits for a Settled
 * Page, bounded by a deadline, or answers at once when the action starts a
 * full page load.
 */
export type ActionPage = {
  begin(): Promise<PageAction>;
};

/** An action begun on the page. */
export type PageAction = {
  /** Never throws what `perform` throws: that comes back as `threw`. */
  perform<T>(perform: () => T | Promise<T>): Promise<ActionOutcome<T>>;
};

/**
 * A document's Page State Session: the looks it takes at the page and the
 * actions it runs. It reads the page only through `captureDocument` and
 * `actionPage`.
 */
export class PageStateSession {
  // The synthetic refs this session's trees mint for themselves.
  private refFactory = treeRefAllocator();
  // The document the session's captures are of, once it has taken one.
  private document: Capture["document"] | undefined;

  constructor(
    private readonly captureDocument: CapturePage,
    private readonly actionPage: ActionPage
  ) {}

  /** `capture` as the session reads it: its tree and marks. */
  private read(capture: Capture): PageCapture {
    // Another document, which a full load replaced the old one with, mints
    // its own synthetic refs.
    if (this.document !== capture.document) {
      this.document = capture.document;
      this.refFactory = treeRefAllocator();
    }
    const { tree, pomRootMarks } = structureCapture(capture, this.refFactory);
    return {
      tree,
      pomRootMarks,
      ...(capture.renamed
        ? { renamed: new Map(Object.entries(capture.renamed)) }
        : {}),
    };
  }

  /**
   * Capture the page. Its refs, `e` and `s_` alike, are the document's own,
   * so a ref a look showed names the element it showed.
   */
  async look({ keep, ready }: CaptureAsk = {}): Promise<PageStateLook> {
    const capture = this.read(await this.captureDocument(keep, ready));
    return { ...capture, ...renderPageState(capture) };
  }

  /**
   * Run `perform` as an action: wait for a Settled Page after it and answer
   * with what it returned, when that is JSON, and whether the page settled
   * before the deadline. What `perform` throws travels on once the page
   * settled.
   *
   * An action that starts a full page load answers at once when the page
   * reports the load start, before the old document goes away, else once
   * `perform` returns, with the URL that is loading. `perform` and the
   * settle wait are left to finish on their own; their outcome is never
   * reported. A navigation that stays in the document leaves the action to
   * settle as usual.
   */
  async runAction(perform: () => unknown): Promise<ActionResult> {
    const action = await this.actionPage.begin();
    const outcome = await action.perform(perform);
    if (outcome.kind === "loading")
      return { settled: false, loading: outcome.url };
    if (outcome.kind === "threw") throw outcome.error;
    return {
      settled: outcome.stable,
      ...(outcome.result !== undefined && isJsonValue(outcome.result)
        ? { result: outcome.result }
        : {}),
    };
  }
}
