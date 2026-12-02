import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { ArrivalPage } from "#pom/ArrivalPage";
import { PressActsPage } from "#pom/PressActsPage";
import { expect, test, type Recording } from "./fixtures";

// Issue #1529: a page that acts on the press can take the pressed element
// away, or leave, before the release. The browser then fires no click and
// Playwright reports nothing; the recorder records the press itself, as a
// click marked `pressOnly`, when the page acted on it.

/** Presses Finish and reads the package the recorder saved. */
async function finish({ recorder }: Recording) {
  expect(await recorder.send({ type: "finish" })).toBe("applied");
  const outcome = await recorder.done;
  if (outcome.kind !== "saved") throw new Error("Nothing was saved.");
  return readFile(join(outcome.folder, "package.yaml"), "utf8");
}

/** The package's Interactions, each as its own text. */
const interactionsIn = (text: string) =>
  text.split("- kind: interaction").slice(1);

/** The ref the package's trees give the element of this role and name. */
const refOf = (text: string, element: string) =>
  new RegExp(`\\[ref=(e\\d+)\\] ${element}`).exec(text)?.[1];

for (const mode of ["launch", "attach"] as const)
  test.describe(`a press the page acts on, with no click after it (${mode})`, () => {
    test.use({ recordedBrowser: mode });

    test("an option picked on the press is a step that names the option, with what the pick changed", async ({
      startRecording,
    }) => {
      const recording = await startRecording("/press-acts.html");
      const { recorder, page, person } = recording;
      const pressActs = new PressActsPage(page);
      expect(await recorder.send({ type: "record" })).toBe("applied");
      await person.pause();

      await person.click(pressActs.city);
      await person.type("P");
      await expect(pressActs.cityOption("Paris")).toBeVisible();
      // A person reads the list before picking from it.
      await person.pause();
      await person.click(pressActs.cityOption("Paris"));
      await expect(pressActs.city).toHaveValue("Paris");
      await person.pause();

      const text = await finish(recording);
      const [clicked, typed, picked, ...more] = interactionsIn(text);
      expect(more).toEqual([]);
      expect(clicked).toContain("type: click");
      expect(typed).toContain("type: fill");
      expect(picked).toContain("type: click");
      expect(picked).toContain("pressOnly: true");
      expect(picked).not.toContain("targetSelector");
      expect(picked).toContain(`targetRef: ${refOf(text, 'option "Paris"')}\n`);
      // What the pick changed is the press's, not a change of the page's own.
      expect(picked).toContain("Picked Paris");
      expect(text).not.toContain("kind: change");
    });

    test("a button that leaves the page on the press is a step of the page it was pressed on, which the recording keeps", async ({
      startRecording,
    }) => {
      const recording = await startRecording("/press-acts.html");
      const { recorder, page, person } = recording;
      const pressActs = new PressActsPage(page);
      const arrival = new ArrivalPage(page);
      expect(await recorder.send({ type: "record" })).toBe("applied");
      // The page is read as it arrived before anything is done on it.
      await person.pause();

      await person.click(pressActs.goButton);
      await page.waitForURL(/arrival\.html$/);
      await person.pause();
      await person.click(arrival.countUpButton);
      await expect(arrival.count).toHaveText("Count: 1");
      await person.pause();

      const text = await finish(recording);
      const [left, arrived, ...more] = text.split("- visitId: ").slice(1);
      expect(more).toEqual([]);
      expect(left).toMatch(/press-acts\.html\n\s+cause: initial/);
      expect(left).toContain("pressOnly: true");
      expect(left).toContain(`targetRef: ${refOf(left!, 'button "Go"')}\n`);
      expect(arrived).toMatch(/arrival\.html\n\s+cause: navigate/);
      expect(interactionsIn(arrived!)).toHaveLength(1);
      expect(arrived).toContain(
        'targetSelector: internal:role=button[name="Count up"i]'
      );
    });

    test("a button that removes itself on the press is a step, so a recording of it alone is saved", async ({
      startRecording,
    }) => {
      const recording = await startRecording("/press-acts.html");
      const { recorder, page, person } = recording;
      const pressActs = new PressActsPage(page);
      expect(await recorder.send({ type: "record" })).toBe("applied");
      await person.pause();

      await person.click(pressActs.dismissButton);
      await expect(pressActs.status).toHaveText("Dismissed");
      await person.pause();

      const text = await finish(recording);
      const [dismissed, ...more] = interactionsIn(text);
      expect(more).toEqual([]);
      expect(dismissed).toContain("pressOnly: true");
      expect(dismissed).toContain(
        `targetRef: ${refOf(text, 'button "Dismiss"')}\n`
      );
      expect(dismissed).toContain("Dismissed");
    });

    // Issue #1552: a press let go on another element than it was made on
    // gets a click on the element that holds both, which the person never
    // pressed. It is recorded as its press, and only when the page acted.
    test("text selected across two paragraphs and a press let go beside its button are no step: a recording of them alone is empty", async ({
      startRecording,
    }) => {
      const { recorder, page, person } =
        await startRecording("/press-acts.html");
      const pressActs = new PressActsPage(page);
      expect(await recorder.send({ type: "record" })).toBe("applied");
      await person.pause();

      await person.drag(
        await person.middleOf(pressActs.firstParagraph),
        await person.middleOf(pressActs.secondParagraph)
      );
      await person.pause();
      const save = await person.middleOf(pressActs.saveButton);
      await person.drag(save, { x: save.x + 300, y: save.y });
      await person.pause();
      await expect(pressActs.status).toHaveText("");

      expect(await recorder.send({ type: "finish" })).toBe("applied");
      expect(await recorder.done).toEqual({ kind: "empty" });
    });

    test("a menu chosen from by press, drag and release is a step that names the menu's button, with what the choice changed", async ({
      startRecording,
    }) => {
      const recording = await startRecording("/press-acts.html");
      const { recorder, page, person } = recording;
      const pressActs = new PressActsPage(page);
      expect(await recorder.send({ type: "record" })).toBe("applied");
      await person.pause();

      // The menu's first item comes up right under the button, both 32
      // pixels high: let go 32 pixels below the button's middle.
      const actions = await person.middleOf(pressActs.actionsButton);
      await person.drag(actions, { x: actions.x, y: actions.y + 32 });
      await expect(pressActs.status).toHaveText("Chose Copy");
      await person.pause();

      const text = await finish(recording);
      const [chosen, ...more] = interactionsIn(text);
      expect(more).toEqual([]);
      expect(chosen).toContain("type: click");
      expect(chosen).toContain("pressOnly: true");
      expect(chosen).not.toContain("targetSelector");
      expect(chosen).toContain(
        `targetRef: ${refOf(text, 'button "Actions"')}\n`
      );
      expect(chosen).toContain("Chose Copy");
    });
  });

test("a drag that changes nothing on the page is no step: a recording of it alone is empty", async ({
  startRecording,
}) => {
  const { recorder, page, person } = await startRecording("/press-acts.html");
  const pressActs = new PressActsPage(page);
  expect(await recorder.send({ type: "record" })).toBe("applied");
  await person.pause();

  const from = await person.middleOf(pressActs.dragMe);
  await person.drag(from, { x: from.x + 200, y: from.y + 100 });
  await person.pause();

  expect(await recorder.send({ type: "finish" })).toBe("applied");
  expect(await recorder.done).toEqual({ kind: "empty" });
});
