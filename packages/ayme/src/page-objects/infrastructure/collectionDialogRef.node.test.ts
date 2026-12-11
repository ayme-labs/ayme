import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import type { Locator, Page } from "@playwright/test";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  inspectorPortOf,
  observePageObjects,
  registerCompiledPom,
} from "../../internal";
import { ayme } from "../domain";
import type { InspectorLook, PomManifest } from "../../shared";
import { RootedComponent } from "../../../testing/pomRoot.testSupport";
import {
  callerOf,
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// A dialog every row of a collection reaches, portaled out of the rows, as a
// Node Host lists it and an agent calls it (#966).

useChromium();

const names = [
  "Website",
  "Mobile app",
  "API",
  "Documentation",
  "Billing migration",
];

const PROJECTS = `
  <ul>${names
    .map(
      (name, index) =>
        `<li id="project-${index}"><span>${name}</span><button>Rename</button></li>`
    )
    .join("")}</ul>
  <div role="dialog" aria-label="Rename project" hidden>
    <label>Name<input></label><button>Confirm</button>
  </div>
  <p role="status"></p>
  <script>
    const dialog = document.querySelector('[role="dialog"]');
    const input = dialog.querySelector("input");
    let openProject;
    for (const row of document.querySelectorAll("li")) {
      row.querySelector("button").onclick = () => {
        openProject = row;
        input.value = row.querySelector("span").textContent;
        dialog.hidden = false;
      };
    }
    dialog.querySelector("button").onclick = () => {
      const name = openProject.querySelector("span");
      document.querySelector('[role="status"]').textContent =
        "Renamed " + name.textContent + " to " + input.value;
      name.textContent = input.value;
      dialog.hidden = true;
    };
  </script>
`;

async function projectsFixture(rootedDialog: boolean) {
  const page = await pageShowing(PROJECTS);
  class RenameDialog {
    constructor(readonly root: Locator) {}
    async confirm(name: string) {
      await this.root.getByRole("textbox", { name: "Name" }).fill(name);
      await this.root.getByRole("button", { name: "Confirm" }).click();
    }
  }
  if (rootedDialog)
    ayme({ root: (self: RenameDialog) => self.root })(RenameDialog);
  class ProjectRow extends RootedComponent {
    readonly renameDialog = new RenameDialog(
      this.root.page().getByRole("dialog", { name: "Rename project" })
    );
    async openRename() {
      await this.root.getByRole("button", { name: "Rename" }).click();
      return this.renameDialog;
    }
  }
  class ProjectsPage {
    constructor(readonly page: Page) {}
    projects() {
      return names.map(
        (_, index) => new ProjectRow(this.page.locator(`#project-${index}`))
      );
    }
  }
  const renameDialog: PomManifest = {
    className: "RenameDialog",
    members: [],
    components: [],
    tools: [
      {
        methodName: "confirm",
        toolName: "RenameDialog.confirm",
        parameters: [
          { name: "name", optional: false, schema: { type: "string" } },
        ],
      },
    ],
  };
  const projectRow: PomManifest = {
    className: "ProjectRow",
    members: [
      {
        memberName: "renameDialog",
        kind: "component",
        access: "field",
        componentClassName: "RenameDialog",
        collection: false,
      },
    ],
    components: [renameDialog],
    tools: [
      {
        methodName: "openRename",
        toolName: "ProjectRow.openRename",
        parameters: [],
        returnPoms: ["RenameDialog"],
      },
    ],
  };
  registerCompiledPom(RenameDialog, renameDialog);
  registerCompiledPom(ProjectRow, projectRow);
  compiled(ProjectsPage, {
    className: "ProjectsPage",
    members: [
      {
        memberName: "projects",
        kind: "component",
        access: "method",
        componentClassName: "ProjectRow",
        collection: true,
      },
    ],
    components: [projectRow, renameDialog],
    tools: [],
  });
  return { page, ProjectsPage };
}

const look = async (host: NodeHost) =>
  (await inspectorPortOf(host).request("look", undefined)) as InspectorLook;

/** The Page Object id of the instance rooted at `label`'s root, as `tool` lists it. */
async function rootId(host: NodeHost, label: string, tool: string) {
  const { targets, rootedInstances } = await look(host);
  const ref = targets.find(({ path }) => path === `${label}.@root`)?.ref;
  const id = rootedInstances[tool]?.find(
    (instance) => ref !== undefined && instance.ref === ref
  )?.id;
  if (!id) throw new Error(`No root id for ${label}.`);
  return id;
}

const pageObjectToolNames = (host: NodeHost) =>
  host.tools
    .list()
    .filter(({ group }) => group === "pageObject")
    .map(({ name }) => name);

it("#966 targets a shared portaled collection child's own root and refuses a row's id", async () => {
  const { page, ProjectsPage } = await projectsFixture(true);
  const host = await hostOn(page, [ProjectsPage]);
  const agent = callerOf(host);
  await observePageObjects(host);
  const mobileId = await rootId(
    host,
    "ProjectsPage.projects[1]",
    "ProjectRow.openRename"
  );
  const billingId = await rootId(
    host,
    "ProjectsPage.projects[4]",
    "ProjectRow.openRename"
  );
  await agent.run("ProjectRow.openRename", { id: mobileId });
  await observePageObjects(host);

  expect(pageObjectToolNames(host).sort()).toEqual([
    "ProjectRow.openRename",
    "RenameDialog.confirm",
  ]);
  const state = await look(host);
  const text = renderCompactStructuralNodeForest(state.projected);
  const tree = await pageObjectTree(host);
  const dialogId = tree.match(/RenameDialog (po\d+)/)?.[1];
  expect(dialogId, tree).toBeDefined();
  expect(text.match(/RenameDialog/g)).toHaveLength(1);
  expect(text).not.toContain("renameDialog");

  // Five separate children resolve to one dialog instance.
  expect(state.rootedInstances["RenameDialog.confirm"]).toMatchObject([{}]);
  await agent.run("RenameDialog.confirm", {
    id: dialogId,
    args: { name: "Mobile v2" },
  });
  const textOf = (selector: string) => page.locator(selector).textContent();
  expect(await textOf('[role="status"]')).toBe(
    "Renamed Mobile app to Mobile v2"
  );
  expect(await textOf("#project-1 span")).toBe("Mobile v2");
  expect(await textOf("#project-4 span")).toBe("Billing migration");

  // Reopen it so the row's id is refused while the action is available.
  await agent.run("ProjectRow.openRename", { id: mobileId });
  await observePageObjects(host);
  await expect(
    agent.run("RenameDialog.confirm", {
      id: billingId,
      args: { name: "Wrong project" },
    })
  ).rejects.toThrow(
    `Cannot call RenameDialog.confirm on Page Object "${billingId}": it is not a RenameDialog on the page.`
  );
  expect(await textOf("#project-1 span")).toBe("Mobile v2");
  expect(await textOf("#project-4 span")).toBe("Billing migration");
  expect(await page.locator("input").inputValue()).toBe("Mobile v2");
  expect(
    await page
      .locator('[role="dialog"]')
      .evaluate((dialog) => (dialog as HTMLElement).hidden)
  ).toBe(false);
});

it("#966 refuses a root-less dialog child of a collection item at registration", async () => {
  const { page, ProjectsPage } = await projectsFixture(false);
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => logged.mockRestore());
  const host = await hostOn(page, [ProjectsPage]);
  expect(logged).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      message:
        'The Page Object class "RenameDialog" declares no root and has many instances below a collection: ProjectsPage.projects[].renameDialog (below a collection).',
    })
  );
  await observePageObjects(host);
  expect(pageObjectToolNames(host)).toEqual(["ProjectRow.openRename"]);
  await expect(
    callerOf(host).run("RenameDialog.confirm", { name: "Wrong project" })
  ).rejects.toThrow('There is no tool "RenameDialog.confirm".');
});
