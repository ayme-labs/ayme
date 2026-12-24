import { ayme } from "@ayme-dev/ayme";

@ayme
export class NonPublicMisnamedActionsPom {
  @ayme.action()
  save() {}

  @ayme.action()
  private ["archive-item"]() {}

  @ayme.action()
  protected ["delete-item"]() {}

  @ayme.action()
  static ["import-items"]() {}

  @ayme.action()
  #restore() {}
}
