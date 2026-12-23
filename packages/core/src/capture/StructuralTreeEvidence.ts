import type { StructuralTree } from "../tree/StructuralTree";

export interface StructuralTreeEvidence {
  resolve(): Promise<StructuralTree>;
}
