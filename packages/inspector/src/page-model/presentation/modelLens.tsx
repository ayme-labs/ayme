import type { ReactNode } from "react";

import {
  walk,
  type ModelMember,
  type PageModel,
  type PageObjectNode,
} from "../domain/pageModel";
import type { ObjectTree as ObjectTreeState } from "../domain/objectTree";
import { Empty } from "../../shared/view";
import type {
  Lens,
  OnHover,
  RenderRun,
  SearchEntry,
  Selection,
} from "../../navigation/domain";
import { ModelDetail, ObjectDetail, PageDetail } from "../view/ModelDetails";
import { ModelList } from "./ModelList";
import { ObjectTree } from "./ObjectTree";

/**
 * The Model lens: the Page Object Models the page knows. It owns the model
 * selections and the pins of a model's simple children; a model's detail
 * leads to its Page Objects, which the Page lens shows.
 */
export function modelLens({
  pageModel,
  selection,
  onSelect,
  onHover,
  renderRun,
}: {
  pageModel: PageModel;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  renderRun: RenderRun;
}): Lens {
  const byPath = new Map(
    [...walk(pageModel.objects)].map((node) => [node.path, node])
  );
  const selectModel = (className: string) =>
    onSelect({ kind: "model", className });
  return {
    id: "model",
    label: "Model",
    tree: (
      <ModelList
        models={pageModel.models}
        selection={selection}
        onPickModel={selectModel}
      />
    ),
    searchEntries: modelSearchEntries(pageModel, byPath),
    detail: (selected) => {
      // A model's simple child is pinned on the model's own detail.
      const className = selected.kind === "member" ? selected.model : undefined;
      const model = pageModel.models.find((candidate) =>
        selected.kind === "model"
          ? candidate.className === selected.className
          : candidate.className === className
      );
      // A model the page no longer knows has no detail: the app sends its
      // selection back to the page.
      if (!model) return undefined;
      return (
        <ModelDetail
          model={model}
          actions={model.actions}
          instances={model.instancePaths.flatMap(
            (path) => byPath.get(path) ?? []
          )}
          pinned={selected.kind === "member" ? selected.path : undefined}
          onHover={onHover}
          renderRun={renderRun}
          onOpenModel={selectModel}
          onOpenObject={(node) => onSelect({ kind: "object", path: node.path })}
          onPin={(path) =>
            onSelect({ kind: "member", path, model: model.className })
          }
        />
      );
    },
  };
}

/**
 * The Page Objects on the page, for the Page lens: their tree under the page
 * itself, what search finds of them, and the details of the page and a Page
 * Object, which shows its pinned simple child.
 */
export function pageObjects({
  host,
  pageModel,
  pageTools = [],
  selection,
  onSelect,
  onHover,
  renderRun,
  objectTree,
  onObjectTreeChange,
}: {
  /** The page's host, e.g. localhost:5173. */
  host: string;
  pageModel: PageModel;
  /** The page-wide tools the page's detail runs, e.g. page_objects. */
  pageTools?: readonly string[];
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Called with what the pointer is over, for the page's dashed highlight. */
  onHover: OnHover;
  renderRun: RenderRun;
  /** How the object tree is opened up, which the tab keeps. */
  objectTree: ObjectTreeState;
  onObjectTreeChange: (objectTree: ObjectTreeState) => void;
}) {
  const nodes = [...walk(pageModel.objects)];
  const byPath = new Map(nodes.map((node) => [node.path, node]));
  const ownerOf = new Map(
    nodes.flatMap((node) =>
      node.children.map((child) => [child.path, node.path] as const)
    )
  );

  const selectPage = () => onSelect({ kind: "page" });
  const selectObject = (node: PageObjectNode) =>
    onSelect({ kind: "object", path: node.path });
  const selectModel = (className: string) =>
    onSelect({ kind: "model", className });
  const pin = (path: string) => onSelect({ kind: "member", path });
  const openObject = (path: string) => {
    const node = byPath.get(path);
    if (node) selectObject(node);
  };
  const objectDetail = (node: PageObjectNode, pinned?: string) => (
    <ObjectDetail
      node={node}
      owner={ownerOf.get(node.path)}
      pinned={pinned}
      onHover={onHover}
      renderRun={renderRun}
      onOpenModel={selectModel}
      onOpenObject={openObject}
      onPin={pin}
    />
  );

  return {
    tree: (
      <ObjectTree
        host={host}
        objects={pageModel.objects}
        selection={selection}
        onHover={onHover}
        onPickPage={selectPage}
        onPickObject={selectObject}
        objectTree={objectTree}
        onObjectTreeChange={onObjectTreeChange}
      />
    ),
    searchEntries: objectSearchEntries(nodes),
    /** The detail of the page, a Page Object or a child; undefined otherwise. */
    detail: (selected: Selection): ReactNode | undefined => {
      if (selected.kind === "page")
        return (
          <PageDetail
            host={host}
            pages={pageModel.objects}
            modelCount={pageModel.models.length}
            tools={pageTools}
            renderRun={renderRun}
            onHover={onHover}
            onOpenObject={selectObject}
          />
        );
      if (selected.kind === "object") {
        const node = byPath.get(selected.path);
        // Gone from the page model: no detail, and back to the page.
        return node && objectDetail(node);
      }
      // A Page Object's child. A model's, with `model`, is the Model lens's.
      if (selected.kind === "member" && selected.model === undefined) {
        // A simple child is pinned on its Page Object's detail.
        const owner = nodes.find(
          (node) =>
            node.kind !== "collection" &&
            node.members.some(
              (member) =>
                member.path === selected.path && member.kind === "locator"
            )
        );
        if (owner) return objectDetail(owner, selected.path);
        // A part selected as a member, as an earlier Inspector stored it.
        const part = byPath.get(selected.path);
        if (part) return objectDetail(part);
        // A model's child, as an earlier Inspector stored it: back to the page.
        if (
          pageModel.models.some((model) =>
            model.members.some((member) => member.path === selected.path)
          )
        )
          return undefined;
        return <Empty>{selected.path} is no longer on the page.</Empty>;
      }
      return undefined;
    },
  };
}

function objectSearchEntries(nodes: readonly PageObjectNode[]): SearchEntry[] {
  return nodes.map((node): SearchEntry => ({
    key: `object:${node.path}`,
    kind: "Object",
    label: node.path,
    description:
      node.kind === "collection"
        ? `${node.className}[] · ${node.itemCount ?? 0} items`
        : `${node.className}${node.live ? "" : " · Not present"}`,
    selection: { kind: "object", path: node.path },
    ...(node.live ? { highlightPath: node.path } : {}),
  }));
}

function modelSearchEntries(
  pageModel: PageModel,
  byPath: ReadonlyMap<string, PageObjectNode>
): SearchEntry[] {
  return pageModel.models.flatMap((model): SearchEntry[] => {
    const onPage = model.instancePaths.length;
    const selection: Selection = { kind: "model", className: model.className };
    // The one Page Object of the model on the page, which a child opens in.
    const only = onPage === 1 ? model.instancePaths[0] : undefined;
    const childSelection = (
      member: ModelMember
    ): Pick<SearchEntry, "selection" | "lens"> => {
      const onObject = only && `${only}.${member.name}`;
      if (member.kind === "locator")
        return onObject
          ? { selection: { kind: "member", path: onObject }, lens: "page" }
          : {
              selection: {
                kind: "member",
                path: member.path,
                model: model.className,
              },
            };
      return onObject && byPath.has(onObject)
        ? { selection: { kind: "object", path: onObject }, lens: "page" }
        : { selection: { kind: "model", className: member.className! } };
    };
    return [
      {
        key: `model:${model.className}`,
        kind: "POM",
        label: model.className,
        description: `Page object · ${onPage ? `${onPage} on page` : "not present"}`,
        selection,
      },
      ...model.actions.map((action) => ({
        key: `action:${model.className}.${action.name}`,
        kind: "Action",
        label: `${model.className}.${action.name}`,
        description: [action.description, !action.live && "Not present."]
          .filter(Boolean)
          .join(" "),
        selection,
      })),
      ...model.members.map((member): SearchEntry => ({
        key: `member:${model.className}.${member.name}`,
        kind: "Child",
        label: `${model.className}.${member.name}`,
        description:
          member.kind === "locator"
            ? `locator${member.collection ? "[]" : ""}`
            : `${member.className}${member.collection ? "[]" : ""}`,
        ...childSelection(member),
        ...(onPage ? { highlightPath: member.path } : {}),
      })),
    ];
  });
}
