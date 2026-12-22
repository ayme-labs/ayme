// The Inspector entry (ADR-0049): the Inspector contract, plain data only.
// Nothing here imports the runtime. The Inspector is a client of this.
export { mergeInspectorState } from "./shared";
export type {
  InspectorCommandResult,
  InspectorContract,
  InspectorEvent,
  InspectorHighlightLayer,
  InspectorInteraction,
  InspectorObserver,
  InspectorRun,
  InspectorState,
  ToolInfo,
} from "./shared";
// What the Inspector reads of its own side, with no runtime state: the types
// of the plain data it shows and the pure rules over it. The Inspector takes
// these from here, not from the runtime's root or internal entries (ADR-0049).
export { EXCLUDE_ATTRIBUTE } from "./shared";
export {
  isCollectionElement,
  itemPath,
  joinPath,
  parentPaths,
  pathBelow,
  rootObservationPath,
  rootTargetPath,
  splitMemberPath,
} from "./shared";
export type {
  PublishedToolGroup,
  BuiltInCaller,
  Caller,
  InspectorLook,
  InspectorPageObject,
  InspectorRootedInstance,
  InspectorTarget,
} from "./shared";
export type {
  DestructuredToolParameter,
  JsonPrimitive,
  JsonSchema,
  JsonValue,
  NamedToolParameter,
  PomComponentManifest,
  PomComponentMemberManifest,
  PomDefinition,
  PomLocatorMemberManifest,
  PomManifest,
  PomMemberAccess,
  PomMemberManifest,
  PomMemberObservation,
  RegisteredPomTool,
  ToolManifest,
  ToolParameter,
} from "./shared";
export { callers } from "./shared";
export type { Interaction } from "./runs/domain";
export type { CallSubject } from "./runs/domain";
export type { Run } from "./runs/application";
export type {
  ProjectedStructuralNode,
  ProjectedStructuralNodeForest,
} from "@ayme-dev/core/structural-observation";
export type { SchemaViolation } from "@ayme-dev/core/tool-input";
export { toolInputViolations } from "@ayme-dev/core/tool-input";
export {
  inputSchemaFor,
  patternViolations,
  renderActionParameters,
  renderPomDefinitions,
  renderSchema,
  rootlessClassRefusals,
} from "./page-objects/domain";
