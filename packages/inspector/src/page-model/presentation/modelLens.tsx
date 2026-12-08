import type { ReactNode } from "react";

import { walk, type PageModel, type PageObjectNode } from "../domain/pageModel";
import type { ObjectTree as ObjectTreeState } from "../domain/objectTree";
import { Empty } from "../../shared/view";
import type {
  Lens,
  OnHover,
  RenderRun,
  SearchEntry,
  Selection,
} from "../../navigation/domain";
import {
  MemberDetail,
  ModelDetail,
  ObjectDetail,
  PageDetail,
  type MemberView,
} from "../view/ModelDetails";
import { ModelList } from "./ModelList";
import { ObjectTree } from "./ObjectTree";

/**
 * The Model lens: the Page Object Models the page knows. It owns the model
 * selections; a model's detail leads to its Page Objects and children,
 * whose details the Page lens shows.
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
    searchEntries: modelSearchEntries(pageModel),
    detail: (selected) => {
      if (selected.kind !== "model") return undefined;
      const model = pageModel.models.find(
        (candidate) => candidate.className === selected.className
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
          onHover={onHover}
          renderRun={renderRun}
          onOpenModel={selectModel}
          onOpenObject={(node) => onSelect({ kind: "object", path: node.path })}
          onSelectMember={(path) => onSelect({ kind: "member", path })}
        />
      );
    },
  };
}

/** A Page Object's root element, shown in its detail when its ref is selected. */
export type ObjectElement = {
  ref: string;
  /** What the element offers, folded under the Page Object. */
  content: ReactNode;
};

/**
 * The Page Objects on the page, for the Page lens: their tree under the page
 * itself, what search finds of them, and the details of the page, a Page
 * Object and a child. A child of a model, selected from the Model lens,
 * shows here too.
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

  const selectPage = () => onSelect({ kind: "page" });
  const selectObject = (node: PageObjectNode) =>
    onSelect({ kind: "object", path: node.path });
  const selectModel = (className: string) =>
    onSelect({ kind: "model", className });
  const selectMember = (path: string) => onSelect({ kind: "member", path });
  const openObject = (path: string) => {
    const node = byPath.get(path);
    if (node) selectObject(node);
  };
  const objectDetail = (node: PageObjectNode, element?: ObjectElement) => (
    <ObjectDetail
      node={node}
      elementRef={element?.ref}
      onHover={onHover}
      renderRun={renderRun}
      onOpenModel={selectModel}
      onOpenObject={openObject}
      onSelectMember={selectMember}
    >
      {element?.content}
    </ObjectDetail>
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
      if (selected.kind === "member") {
        const member = findMember(pageModel, nodes, selected.path);
        if (!member)
          return <Empty>{selected.path} is no longer on the page.</Empty>;
        return (
          <MemberDetail
            member={member}
            onHover={onHover}
            onOpenModel={selectModel}
            onOpenObject={openObject}
          />
        );
      }
      return undefined;
    },
    /**
     * The detail of the Page Object whose root element `element` is, with
     * that element under it; undefined when no Page Object has that path.
     */
    rootDetail: (path: string, element: ObjectElement) => {
      const node = byPath.get(path);
      return node && objectDetail(node, element);
    },
  };
}

/**
 * A selected member: one of a Page Object's members by its path, or one of
 * a model's members by its path on the model.
 */
function findMember(
  pageModel: PageModel,
  nodes: readonly PageObjectNode[],
  path: string
): MemberView | undefined {
  for (const node of nodes) {
    if (node.kind === "collection") continue;
    const member = node.members.find((candidate) => candidate.path === path);
    if (member)
      return {
        path,
        name: member.name,
        kind: member.kind,
        ...(member.className === undefined
          ? {}
          : { className: member.className }),
        ...(member.collection === undefined
          ? {}
          : { collection: member.collection }),
        // Stryker disable next-line ConditionalExpression: an undefined description renders the same as none.
        ...(member.description === undefined
          ? {}
          : { description: member.description }),
        live: member.live,
        ...(member.state === undefined ? {} : { state: member.state }),
        owner: { kind: "object", path: node.path },
        ...(member.objectPath === undefined
          ? {}
          : { objectPath: member.objectPath }),
      };
  }
  for (const model of pageModel.models) {
    const member = model.members.find((candidate) => candidate.path === path);
    if (!member) continue;
    const onInstances = model.instancePaths.flatMap(
      (instancePath) =>
        nodes
          .find((node) => node.path === instancePath)
          ?.members.filter(
            (candidate) => candidate.name === member.name && candidate.live
          ) ?? []
    ).length;
    return {
      path,
      name: member.name,
      kind: member.kind,
      ...(member.className === undefined
        ? {}
        : { className: member.className }),
      ...(member.collection === undefined
        ? {}
        : { collection: member.collection }),
      // Stryker disable next-line ConditionalExpression: an undefined description renders the same as none.
      ...(member.description === undefined
        ? {}
        : { description: member.description }),
      live: onInstances > 0,
      ...(onInstances
        ? {
            state: `on ${onInstances} of ${model.instancePaths.length} ${model.className} objects`,
          }
        : {}),
      owner: { kind: "model", className: model.className },
    };
  }
  return undefined;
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

function modelSearchEntries(pageModel: PageModel): SearchEntry[] {
  return pageModel.models.flatMap((model): SearchEntry[] => {
    const onPage = model.instancePaths.length;
    const selection: Selection = { kind: "model", className: model.className };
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
      ...model.members.map((member) => ({
        key: `member:${model.className}.${member.name}`,
        kind: "Child",
        label: `${model.className}.${member.name}`,
        description:
          member.kind === "locator"
            ? `locator${member.collection ? "[]" : ""}`
            : `${member.className}${member.collection ? "[]" : ""}`,
        selection: { kind: "member", path: member.path } as const,
        ...(onPage ? { highlightPath: member.path } : {}),
      })),
    ];
  });
}
