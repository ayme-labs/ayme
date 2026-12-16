import { ayme } from "@ayme-dev/ayme";
import { Controls } from "./Controls";
import { RecorderPage } from "./parts";
import { Timeline } from "./Timeline";

/** The recorder window: its controls above, the recording below. */
@ayme
export class RecorderWindow extends RecorderPage {
  @ayme.child
  get controls(): Controls {
    return new Controls(
      this.page.getByRole("toolbar", { name: "Recorder controls" })
    );
  }
  @ayme.child
  get timeline(): Timeline {
    return new Timeline(this.page.getByRole("main"));
  }

  /** How far down the window is scrolled, in CSS pixels. */
  async scrolled(): Promise<number> {
    return this.page.evaluate(() => scrollY);
  }

  /** Whether the window is scrolled to its end. */
  async atEnd(): Promise<boolean> {
    return this.page.evaluate(
      () => scrollY + innerHeight >= document.documentElement.scrollHeight - 1
    );
  }

  /** Opens the window at its address, and waits until it shows the
   * recorder's state. */
  async open(url: string): Promise<this> {
    await this.page.goto(url);
    return this.ready();
  }

  /** Reloads the window, and waits until it shows the recorder's state. */
  async reload(): Promise<this> {
    await this.page.reload();
    return this.ready();
  }

  /** Until the first state comes, the window says it is connecting; then a
   * control shows the state, or, once the recorder has ended, the status
   * says how. */
  private async ready(): Promise<this> {
    const { recordButton, stopButton, continueButton, status } = this.controls;
    await recordButton
      .or(stopButton)
      .or(continueButton)
      .or(status.filter({ hasText: /\S/ }).filter({ hasNotText: "Connecting" }))
      .first()
      .waitFor();
    return this;
  }
}
