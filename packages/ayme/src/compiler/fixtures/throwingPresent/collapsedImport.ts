import { ayme } from "@ayme-dev/ayme";
// The import is on three lines, which the compiler rewrites to one.
// prettier-ignore
import {
  safe,
} from "./barrel";

@ayme({
  present: () => {
    throw new RangeError(`not ${safe}`);
  },
})
export class CollapsedPage {}
