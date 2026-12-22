import { useCallback, useMemo, useState, type FormEvent } from "react";

import type { CollectionItem, ToolArguments } from "../../runs/domain";
import { needsInput } from "../application/needsInput";
import { runCardLook } from "../domain/press";
import { sameItem } from "../domain/sameItem";
import {
  argumentsFromJson,
  argumentsToJson,
  fieldsOf,
  groupFields,
  initialArguments,
  signatureOf,
  withArgument,
} from "../domain/fields";
import type { RunCardProps } from "./RunCard";

/** The JSON editor's text, and its syntax error, if any. */
export type JsonState = {
  text?: string;
  error?: string;
  /** Where the syntax error is, 1-based. */
  position?: { line: number; column: number };
};

/**
 * A run card's UI logic: its arguments (typed or as JSON), whether its form is open, the item it runs on, its last runs,
 * and what Run does. With nothing to fill in, Run runs at once; otherwise
 * the first press opens the form and the next one runs.
 */
export function useRunCard({
  tool,
  head = true,
  item,
  items = [],
  runs,
  waiting: waitingRuns = [],
  argumentViolations,
  schemaText,
  onRun,
}: RunCardProps) {
  const fields = useMemo(
    () =>
      groupFields(
        fieldsOf(tool.argumentsSchema, { typeOf: schemaText.type }),
        tool.parameters
      ),
    [tool.argumentsSchema, tool.parameters, schemaText]
  );
  const [args, setArgs] = useState(() =>
    initialArguments(tool.argumentsSchema)
  );
  const [json, setJson] = useState<JsonState>();
  // While the JSON editor is open: how its arguments break the tool's schema.
  const violations = useMemo(
    () =>
      json && !json.error && argumentViolations ? argumentViolations(args) : [],
    [json, args, argumentViolations]
  );
  // The fields that can't be sent as they are; while any is, Run doesn't run.
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const setValidity = useCallback(
    (path: string, valid: boolean) =>
      setInvalid((current) => {
        if (valid !== current.has(path)) return current;
        const next = new Set(current);
        if (valid) next.delete(path);
        else next.add(path);
        return next;
      }),
    []
  );
  const [open, setOpen] = useState(false);
  // The item it runs on: its view's or the first one, until the person picks.
  // Kept as the item itself, so a list that changes never puts another in.
  const [pick, setPick] = useState<CollectionItem>();

  const collection = tool.rooted === true;
  const first = item ?? items[0];
  if (collection && !pick && first) setPick(first);
  const onViewItem = item !== undefined && sameItem(item, pick);
  const picking = collection && !onViewItem;
  const target = onViewItem
    ? item
    : items.find((candidate) => sameItem(candidate, pick));
  const goneItem = target || !items.length ? undefined : pick;
  const needs = needsInput(tool, { itemGiven: onViewItem });

  const cardRuns = collection
    ? runs.filter((run) =>
        // An earlier document's ids can name other items in this one.
        run.earlierDocument
          ? run.item?.path === target?.path
          : sameItem(run.item, pick)
      )
    : runs;
  const last = cardRuns[0];
  const lastSuccess = cardRuns.find((run) => run.status === "succeeded");
  const waiting = waitingRuns.some((run) => sameItem(run.item, pick));
  const running = waiting || last?.status === "running";
  const argumentsInvalid =
    invalid.size > 0 || json?.error !== undefined || violations.length > 0;
  const look = runCardLook({
    action: tool.action,
    present: tool.present,
    running,
    needsInput: needs,
    head,
    open,
    hasForm: fields.length > 0 || picking,
    invalid: argumentsInvalid,
    args,
    collection,
    target,
    itemGone: goneItem !== undefined,
  });
  const pressed = look.press;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pressed.kind === "opens-form") setOpen(true);
    if (pressed.kind !== "run") return;
    if (pressed.item) onRun(pressed.input, pressed.item);
    else onRun(pressed.input);
  };

  return {
    head,
    signature: signatureOf(
      tool.argumentsSchema,
      schemaText.signature,
      tool.parameters
    ),
    fields,
    args,
    json,
    violations,
    open,
    collection,
    picking,
    target,
    goneItem,
    look,
    last,
    lastSuccess,
    waiting,
    setValidity,
    submit,
    toggleOpen: () => setOpen(!open),
    pickItem: setPick,
    showJson: (shown: boolean) => setJson(shown ? {} : undefined),
    changeArgument: (
      path: readonly string[],
      value: ToolArguments[string] | undefined
    ) => setArgs((current) => withArgument(current, path, value)),
    changeJson: (text: string) => {
      const parsed = argumentsFromJson(text);
      if (parsed.ok) {
        setArgs(parsed.arguments);
        setJson({ text });
      } else
        setJson({
          text,
          error: parsed.error,
          ...(parsed.position ? { position: parsed.position } : {}),
        });
    },
    /** Pretty-prints the JSON, once it's valid. */
    formatJson: () => {
      if (!json?.error) setJson({ text: argumentsToJson(args) });
    },
  };
}
