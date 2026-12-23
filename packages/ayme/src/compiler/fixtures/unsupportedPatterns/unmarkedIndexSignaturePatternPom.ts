import { ayme } from "@ayme-dev/ayme";

@ayme
export class UnmarkedIndexSignaturePatternPom {
  pick({ a }: Record<string, string>) {
    return a;
  }
}
