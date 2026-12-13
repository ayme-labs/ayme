import { ayme } from "@ayme-dev/ayme";

@ayme({
  present: () => {
    throw new ReferenceError("URLPattern is not defined");
  },
})
export abstract class AppPage {
  @ayme.action({ description: "Open the page." })
  open() {}
}
