import { ayme } from "@ayme-dev/ayme";
import { Header } from "./index";

@ayme
export class IndexPage {
  @ayme.action({ description: "Read the header." })
  header() {
    return String(new Header());
  }
}
