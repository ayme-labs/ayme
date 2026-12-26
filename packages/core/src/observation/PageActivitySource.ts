export interface PageActivitySource {
  subscribe(onActivity: () => void): () => void;
  /**
   * How much longer each thing the page has under way takes, in
   * milliseconds, `Infinity` for one with no end: what keeps changing the
   * page without telling `subscribe`'s listeners. A source that leaves it
   * out knows of none.
   */
  underWay?(): readonly number[];
}
