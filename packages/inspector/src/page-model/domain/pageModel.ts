import type {
  PomDefinition,
  PomMemberObservation,
} from "@ayme-dev/ayme/inspector";
import type {
  PomManifest,
  PomMemberManifest,
  InspectorPageObject,
  ToolManifest,
  ToolParameter,
} from "@ayme-dev/ayme/inspector";

/**
 * The page model the Model lens shows: the Page Objects on the page as a
 * tree, and the Page Object Models the page knows.
 */
export type PageModel = {
  /**
   * The pages with a Page Object on the page, alphabetically, each with its
   * tree of children.
   */
  objects: readonly PageObjectNode[];
  /**
   * The Page Object Models snapshot describes: those with a Page Object on
   * the page first, then the rest, each alphabetically.
   */
  models: readonly PageObjectModel[];
};

/**
 * A node of the object tree: a page, a child Page Object, a collection, or
 * one item of a collection.
 */
export type PageObjectNode = {
  /**
   * Its path from the page, e.g. "ListPage.items[1]". Two registrations of
   * one page class share their paths.
   */
  path: string;
  /** What tells it apart from every other node: its registration and path. */
  key: string;
  /** Its name under its parent: "ListPage", "archiveDialog", "items" or "[1]". */
  name: string;
  kind: "page" | "component" | "collection" | "item";
  /** Its Page Object Model; a collection's items' model. */
  className: string;
  /** Whether it is on the page now. A collection is when it has items. */
  live: boolean;
  /**
   * Why it is not on the page, when Page Object Code threw: the sentence
   * every output names the failure with, without the path, which the node has.
   */
  threw?: string;
  /** A collection's item count. */
  itemCount?: number;
  members: readonly ObjectMember[];
  /** The actions that run on it. A collection's run on one of its items. */
  actions: readonly ObjectAction[];
  children: readonly PageObjectNode[];
};

/** A member of a Page Object, as found on the page now. */
export type ObjectMember = {
  name: string;
  kind: "locator" | "component";
  /** A child Page Object's model. */
  className?: string;
  /** Whether it is a Child Collection, of Page Objects or of elements. */
  collection?: boolean;
  /** A Locator collection's element count, each a target at its index. */
  elementCount?: number;
  /** The description its child declaration gives. */
  description?: string;
  live: boolean;
  /**
   * What the page probe found beyond whether it is on the page, e.g.
   * "1 match", "3 items" or "pending". None for a child Page Object, for a
   * locator with no match, where `live` says all there is, and for one whose
   * read failed, where `threw` says why.
   */
  state?: string;
  /**
   * Why it is not on the page, when its read failed, such as Page Object
   * Code that threw: the sentence every output names it with, without the
   * path, which the member has.
   */
  threw?: string;
  /**
   * Its path from the page, e.g. "ListPage.newItemInput" or "ListPage.items":
   * what selects and highlights it. A collection lists its items by their
   * paths.
   */
  path: string;
  /** A child Page Object's or collection's path, to go to it. */
  objectPath?: string;
};

export type ObjectAction = {
  name: string;
  description?: string;
  /** Its arguments, e.g. "(text: string)". */
  signature: string;
  /** Its Page Object Tool. */
  toolName: string;
  /** Its author marked it destructive: a call cannot be undone. */
  destructive?: true;
  /**
   * Whether it is live: its Page Object is on the page and the session
   * lists its tool, available or not. Its run card says why an unavailable
   * one would not run.
   */
  live: boolean;
};

/** A Page Object Model, as snapshot describes it. */
export type PageObjectModel = {
  className: string;
  description?: string;
  members: readonly ModelMember[];
  actions: readonly ObjectAction[];
  /** The paths of its Page Objects on the page now. */
  instancePaths: readonly string[];
};

export type ModelMember = {
  name: string;
  kind: "locator" | "component";
  className?: string;
  /** Whether it is a Child Collection, of Page Objects or of elements. */
  collection?: boolean;
  /** The description its child declaration gives. */
  description?: string;
  /**
   * Its path on the model, e.g. "ListItem.nameButton": what selects and
   * highlights it on every instance.
   */
  path: string;
};

/** An action's arguments from the parameters it declares, e.g. "(text: string)". */
export type Signature = (parameters: readonly ToolParameter[]) => string;

/**
 * Builds the page model from the registered Page Objects, the live tools
 * (the ones the session lists, available or not), the Page Object Model definitions
 * snapshot returns, and how to write an action's signature. An action's
 * description is its registered tool's, which the registrations carry as
 * agents read it, on the page or off it.
 */
export function buildPageModel(
  registrations: readonly InspectorPageObject[],
  liveToolNames: ReadonlySet<string>,
  definitions: readonly PomDefinition[],
  signature: Signature
): PageModel {
  const descriptions = new Map(
    registrations.flatMap(({ tools }) =>
      tools.map((tool) => [tool.name, tool.agentDescription] as const)
    )
  );
  // An action the registry has no tool for yet keeps what its author wrote.
  const describe = (toolName: string, own: string | undefined) =>
    descriptionOf(
      descriptions.has(toolName) ? descriptions.get(toolName) : own
    );
  const registered = registrations.map((registration) =>
    withKeys(
      pageObject(registration, { liveToolNames, signature, describe }),
      registration.id
    )
  );
  const instances = [...walk(registered)].filter(isInstanceOnPage);
  const rootMembers = rootMemberPaths(registrations, registered);
  // A page with nothing on the page is left out: pages registered at setup
  // would otherwise crowd the tree on every route. Its model still lists it.
  const objects = registered
    .filter((node) => [...walk([node])].some(isInstanceOnPage))
    .sort(byName((node) => node.name));
  const models = definitions.map((definition): PageObjectModel => ({
    className: definition.name,
    ...(definition.description === undefined
      ? {}
      : { description: definition.description }),
    members: definition.children
      .map((member) => modelMember(definition.name, member))
      .filter((member) => !rootMembers.has(member.path)),
    actions: definition.actions.map((action) => {
      const toolName = `${definition.name}.${action.name}`;
      return {
        name: action.name,
        ...describe(toolName, action.description),
        signature: signature(action.parameters),
        toolName,
        ...(action.destructive ? { destructive: true as const } : {}),
        live: liveToolNames.has(toolName),
      };
    }),
    instancePaths: instances
      .filter((node) => node.className === definition.name)
      .map((node) => node.path),
  }));
  const onPage = models.filter((model) => model.instancePaths.length > 0);
  const offPage = models.filter((model) => model.instancePaths.length === 0);
  const byClassName = byName((model: PageObjectModel) => model.className);
  return {
    objects,
    models: [...onPage.sort(byClassName), ...offPage.sort(byClassName)],
  };
}

/**
 * A Page Object on the page. A collection is not one: it counts the items
 * built, present or not.
 */
function isInstanceOnPage(node: PageObjectNode) {
  return node.kind !== "collection" && node.live;
}

function byName<T>(name: (item: T) => string) {
  return (a: T, b: T) => name(a).localeCompare(name(b));
}

type UnkeyedNode = Omit<PageObjectNode, "key" | "children"> & {
  children: readonly UnkeyedNode[];
};

function withKeys(node: UnkeyedNode, registrationId: string): PageObjectNode {
  return {
    ...node,
    key: `${registrationId}:${node.path}`,
    children: node.children.map((child) => withKeys(child, registrationId)),
  };
}

/** Every node of the object tree, depth first. */
export function* walk(
  nodes: readonly PageObjectNode[]
): Generator<PageObjectNode> {
  for (const node of nodes) {
    yield node;
    yield* walk(node.children);
  }
}

/** A description as an object to spread: none when it has none. */
function descriptionOf(description: string | undefined) {
  return description === undefined ? {} : { description };
}

function pageObject(
  registration: InspectorPageObject,
  {
    liveToolNames,
    signature,
    describe,
  }: Pick<Context, "liveToolNames" | "signature" | "describe">
): UnkeyedNode {
  const { manifest } = registration;
  const context: Context = {
    registration,
    presentPaths: new Set(registration.presentPaths),
    liveToolNames,
    signature,
    describe,
    components: new Map(
      manifest.components.map((component) => [component.className, component])
    ),
    observations: new Map(
      registration.memberObservations.map((observation) => [
        observation.memberName,
        observation,
      ])
    ),
  };
  return {
    path: manifest.className,
    name: manifest.className,
    kind: "page",
    className: manifest.className,
    live: context.presentPaths.has(""),
    ...threwAt(context, ""),
    ...objectParts(context, manifest, ""),
  };
}

type Context = {
  registration: InspectorPageObject;
  /** The paths of the objects on the page, for lookups as the tree is built. */
  presentPaths: ReadonlySet<string>;
  liveToolNames: ReadonlySet<string>;
  signature: Signature;
  /** An action's description, by its tool's name and its author's text. */
  describe: (
    toolName: string,
    own: string | undefined
  ) => { description?: string };
  components: ReadonlyMap<string, PomManifest["components"][number]>;
  observations: ReadonlyMap<string, PomMemberObservation>;
};

/**
 * A Page Object's members, actions and children, at a path from its page,
 * e.g. "items[1]", and at its tools' path, which has no item indices, e.g.
 * "items[]".
 */
function objectParts(
  context: Context,
  model: {
    className: string;
    members: readonly PomMemberManifest[];
    tools: readonly ToolManifest[];
  },
  path: string,
  ancestors: ReadonlySet<string> = new Set()
) {
  const members: ObjectMember[] = [];
  const children: UnkeyedNode[] = [];
  const pageName = context.registration.id;
  for (const member of model.members) {
    const memberPath = path
      ? `${path}.${member.memberName}`
      : member.memberName;
    // The member that resolved to the root is the root, not a child.
    if (context.registration.rootMemberPaths.includes(memberPath)) continue;
    if (member.kind === "locator") {
      const observation = context.observations.get(memberPath);
      members.push({
        name: member.memberName,
        kind: "locator",
        ...(member.collection === true && {
          collection: true,
          elementCount: isPresent(observation) ? observation.count : 0,
        }),
        ...descriptionOf(member.description),
        live: observation !== undefined && isPresent(observation),
        ...locatorState(observation),
        ...threwOf(observation?.error),
        path: `${pageName}.${memberPath}`,
      });
      continue;
    }

    const component = context.components.get(member.componentClassName);
    const nested = new Set(ancestors).add(member.componentClassName);
    const childParts = (childPath: string) =>
      component &&
      (!ancestors.has(member.componentClassName) ||
        context.presentPaths.has(childPath) ||
        context.observations.has(`${childPath}.root`))
        ? objectParts(context, component, childPath, nested)
        : {
            members: [],
            actions: component
              ? actionsAt(context, component.tools, childPath)
              : [],
            children: [],
          };

    if (member.collection) {
      const collection = collectionAt(context, member, memberPath, childParts);
      children.push(collection);
      members.push({
        name: member.memberName,
        kind: "component",
        className: member.componentClassName,
        collection: true,
        ...descriptionOf(member.description),
        live: collection.live,
        // A getter that threw left no count to show.
        ...(collection.threw === undefined
          ? { state: plural(collection.itemCount ?? 0, "item", "items") }
          : { threw: collection.threw }),
        path: collection.path,
        objectPath: collection.path,
      });
      continue;
    }

    const live = context.presentPaths.has(memberPath);
    const child: UnkeyedNode = {
      path: `${pageName}.${memberPath}`,
      name: member.memberName,
      kind: "component",
      className: member.componentClassName,
      live,
      ...threwAt(context, memberPath),
      ...childParts(memberPath),
    };
    children.push(child);
    members.push({
      name: member.memberName,
      kind: "component",
      className: member.componentClassName,
      ...descriptionOf(member.description),
      live,
      ...threwOf(child.threw),
      path: child.path,
      objectPath: child.path,
    });
  }

  return {
    members,
    actions: actionsAt(context, model.tools, path),
    children,
  };
}

/**
 * The actions of a model at one place on the page, the object's path there,
 * with their tools. They are live only while that object is on the page: a
 * Page Object of the same model elsewhere keeps the tool listed.
 */
function actionsAt(
  context: Context,
  tools: readonly ToolManifest[],
  at: string | boolean
): ObjectAction[] {
  const present = typeof at === "boolean" ? at : context.presentPaths.has(at);
  return tools.map((action) => ({
    name: action.methodName,
    ...context.describe(action.toolName, action.description),
    signature: context.signature(action.parameters),
    toolName: action.toolName,
    ...(action.destructive ? { destructive: true as const } : {}),
    live: present && context.liveToolNames.has(action.toolName),
  }));
}

function modelMember(
  className: string,
  member: PomMemberManifest
): ModelMember {
  const path = `${className}.${member.memberName}`;
  if (member.kind === "locator")
    return {
      name: member.memberName,
      kind: "locator",
      ...(member.collection === true && { collection: true }),
      ...descriptionOf(member.description),
      path,
    };
  return {
    name: member.memberName,
    kind: "component",
    className: member.componentClassName,
    collection: member.collection,
    ...descriptionOf(member.description),
    path,
  };
}

/**
 * The model paths, e.g. "ListItem.container", of the members the runtime
 * found resolving to their Page Object's root on some instance: the root,
 * which a model does not list among its members.
 */
function rootMemberPaths(
  registrations: readonly InspectorPageObject[],
  objects: readonly PageObjectNode[]
): ReadonlySet<string> {
  const classNames = new Map(
    [...walk(objects)].map((node) => [node.path, node.className])
  );
  return new Set(
    registrations.flatMap((registration) =>
      [...registration.rootMemberPaths].flatMap((memberPath) => {
        const at = memberPath.lastIndexOf(".");
        const objectPath =
          at < 0
            ? registration.id
            : `${registration.id}.${memberPath.slice(0, at)}`;
        const className = classNames.get(objectPath);
        return className === undefined
          ? []
          : [`${className}.${memberPath.slice(at + 1)}`];
      })
    )
  );
}

/**
 * The Child Collection `member` at `memberPath`, with its items. Its getter's
 * failure, when it threw, is its own observation's error.
 */
function collectionAt(
  context: Context,
  member: PomMemberManifest & { kind: "component" },
  memberPath: string,
  childParts: (childPath: string) => ReturnType<typeof objectParts>
): UnkeyedNode {
  const pageName = context.registration.id;
  const observation = context.observations.get(memberPath);
  const count = observation?.count ?? 0;
  const component = context.components.get(member.componentClassName);
  const items = Array.from({ length: count }, (_, index) => {
    const itemPath = `${memberPath}[${index}]`;
    return {
      path: `${pageName}.${itemPath}`,
      name: `[${index}]`,
      kind: "item" as const,
      className: member.componentClassName,
      live: context.presentPaths.has(itemPath),
      ...threwAt(context, itemPath),
      ...childParts(itemPath),
    };
  });
  return {
    path: `${pageName}.${memberPath}`,
    name: member.memberName,
    kind: "collection",
    className: member.componentClassName,
    live: count > 0,
    ...threwOf(observation?.error),
    itemCount: count,
    members: items.map((item) => ({
      name: item.name,
      kind: "component",
      className: member.componentClassName,
      live: item.live,
      ...threwOf(item.threw),
      path: item.path,
      objectPath: item.path,
    })),
    // A collection's actions run on one of its items: live while one of
    // them is on the page.
    actions: component
      ? actionsAt(
          context,
          component.tools,
          items.some((item) => item.live)
        )
      : [],
    children: items,
  };
}

/** `threw` as a part of a node or member: none while nothing threw. */
function threwOf(threw: string | undefined): { threw?: string } {
  return threw === undefined ? {} : { threw };
}

/**
 * Why the Page Object at `path` is not on the page, when Page Object Code
 * threw: its present or root predicate's failure, or, for a child, its
 * getter's, which its root's observation carries.
 */
function threwAt(context: Context, path: string): { threw?: string } {
  return threwOf(
    context.registration.threw?.[path] ??
      context.observations.get(path ? `${path}.root` : "root")?.error
  );
}

function isPresent(
  observation: PomMemberObservation | undefined
): observation is PomMemberObservation {
  return (
    observation !== undefined &&
    observation.error === undefined &&
    observation.count > 0
  );
}

function locatorState(observation: PomMemberObservation | undefined): {
  state?: string;
} {
  if (!observation) return { state: "pending" };
  if (observation.count === 0) return {};
  return { state: plural(observation.count, "match", "matches") };
}

function plural(count: number, singular: string, pluralForm: string) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Whether the page model knows a Page Object Child by its path, on the page
 * or not: one of a Page Object's, or one of a model's, e.g.
 * "ListItem.nameButton".
 */
export function knowsMember(pageModel: PageModel, path: string): boolean {
  for (const node of walk(pageModel.objects))
    if (node.members.some((member) => member.path === path)) return true;
  return pageModel.models.some((model) =>
    model.members.some((member) => member.path === path)
  );
}
