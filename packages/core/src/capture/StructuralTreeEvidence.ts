import type { MonotonicTimeMs } from "./MonotonicTimeMs";
import type { StructuralTree } from "../tree/StructuralTree";
import type { PageId } from "./PageId";

export interface StructuralTreeEvidence {
  readonly pageId: PageId;
  readonly capturedAt: MonotonicTimeMs;
  resolve(): Promise<StructuralTree>;
}
