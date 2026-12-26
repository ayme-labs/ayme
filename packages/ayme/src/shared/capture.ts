// The In-page Module's capture as every host reads it: plain data only, so
// it crosses into Node as it is (ADR-0049).

/** One document's identity: a new token is a new document. */
export type DocumentToken = string & { readonly __brand: "DocumentToken" };

/**
 * A Page Object Root of the capturing host, its labels coalesced per
 * element: by its own node's Structural Ref, or, when it has no node of its
 * own, by the synthetic ref the module minted for its element and the refs
 * of the nodes inside it, which the host places it over.
 */
export type CapturedRoot =
  | { labels: string[]; ref: string }
  | { labels: string[]; syntheticRef: string; descendantRefs: string[] };

/** One capture of one document: ayme's dual capture, for one host. */
export type Capture = {
  document: DocumentToken;
  url: string;
  /** The distilled page, a Structural Ref on every node. */
  distilledText: string;
  /** Every node of the page, the distilled text's included. */
  fullText: string;
  /** Refs inside an ignored subtree or under an absent Page Object Root. */
  excludedRefs: string[];
  /** This host's present roots: referenced first, then the others from outer to inner. */
  roots: CapturedRoot[];
  /**
   * The refs of the elements the host asked the capture to keep as nodes of
   * their own, which it gave a node; absent when the host asked for none.
   */
  kept?: string[];
  /**
   * The mark this capture gave each element a probe or a reach had named by a
   * synthetic ref first, under that ref: what tells a ref read before the
   * capture from the one the capture shows. Absent when none was renamed.
   */
  renamed?: Record<string, string>;
};

/**
 * What an action came to, once its page settled or a full load replaced its
 * document:
 * `stable` says whether the page went quiet before the deadline. `threw`
 * carries what perform threw.
 */
export type ActionOutcome<T> =
  | { kind: "settled"; result: T; stable: boolean }
  | { kind: "threw"; error: unknown; stable: boolean }
  | { kind: "loading"; url: string };
