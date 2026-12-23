import { useCallback, useId, type ComponentType } from "react";
import { XIcon } from "lucide-react";

import type { JsonValue } from "@ayme-dev/ayme/inspector";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ayme-dev/design-system/components/select";
import { cn } from "@ayme-dev/design-system/lib/utils";

import type { ToolArguments } from "../../runs/domain";
import { focusRing, pressable, pressableIcon } from "../../shared/view";
import {
  initialValues,
  startValue,
  type Field,
  type FieldGroup,
} from "../domain/fields";
import type { ValueType } from "../domain/valueRows";

export const inputClass =
  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
  "h-7.5 w-full min-w-0 rounded-md border border-input bg-background px-2.25 text-xs focus-visible:border-transparent focus-visible:outline-2 focus-visible:outline-ring";

type Change = (path: readonly string[], value: JsonValue | undefined) => void;

/** Whether the field at a path can be sent as it is. */
type Validity = (path: string, valid: boolean) => void;

const alwaysValid: Validity = () => {};

/** The controls of a map of values, and of a value typed as JSON. */
export type FieldControls = {
  map: ComponentType<{
    name: string;
    valueTypes: readonly ValueType[];
    optional: boolean;
    description?: string;
    maxEntries?: number;
    value: JsonValue | undefined;
    onChange: (value: JsonValue | undefined) => void;
    onValidity: (valid: boolean) => void;
  }>;
  json: ComponentType<{
    id?: string;
    "aria-label": string;
    "aria-describedby"?: string;
    className: string;
    value: JsonValue | undefined;
    onChange: (value: JsonValue | undefined) => void;
  }>;
};

const groupClass =
  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
  "m-0 flex flex-col gap-2 rounded-lg border px-2.5 pt-2 pb-2.5";

/**
 * The typed form: one control per field, editing the arguments in place. A
 * destructured parameter's fields sit together in a group without a label.
 */
export function ArgumentsFormView({
  fields,
  values,
  onChange,
  controls,
  onValidity = alwaysValid,
}: {
  fields: readonly (Field | FieldGroup)[];
  values: ToolArguments;
  onChange: Change;
  /** Reports a field that can't be sent as it is, such as a map with a bad row. */
  onValidity?: Validity;
  controls: FieldControls;
}) {
  const rows = (rowFields: readonly Field[]) =>
    rowFields.map((field) => (
      <FieldRow
        key={field.name}
        field={field}
        path={[field.name]}
        value={values[field.name]}
        onChange={onChange}
        onValidity={onValidity}
        controls={controls}
      />
    ));
  return (
    <>
      {fields.map((entry, index) =>
        entry.kind === "group" ? (
          <fieldset key={index} className={groupClass}>
            {entry.optional && (
              <span className="text-xs font-medium text-muted-foreground">
                optional
              </span>
            )}
            {rows(entry.fields)}
          </fieldset>
        ) : (
          rows([entry])
        )
      )}
    </>
  );
}

/** Whether a field holds the default its schema states. */
const holdsDefault = (field: Field, value: JsonValue | undefined) =>
  value !== undefined && value === field.default;

/** What a field's label adds to its type: "optional", "default", both or nothing. */
const noteOf = (field: Field, value: JsonValue | undefined) =>
  [field.optional && "optional", holdsDefault(field, value) && "default"]
    .filter(Boolean)
    .join(" · ");

/**
 * What an empty optional field says of the default its schema states: it is
 * left out, so the tool uses that.
 */
const leftOutNote = (field: Field) =>
  field.optional && field.default !== undefined && field.default !== ""
    ? `Default: ${field.default}`
    : undefined;

/** The list as its label names it: without its options once a row's dropdown shows them. */
const labelled = (field: Field & { kind: "list" }, rows: number): Field =>
  rows && field.item.kind === "choice" ? { ...field, typeLabel: "" } : field;

function FieldLabel({
  field,
  htmlFor,
  noteId,
  note = noteOf(field, undefined),
}: {
  field: Field;
  htmlFor?: string;
  /** The id of its note, by which its control is described. */
  noteId?: string;
  note?: string;
}) {
  const Tag = htmlFor ? "label" : "span";
  return (
    <Tag
      htmlFor={htmlFor}
      className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-xs font-semibold"
    >
      <span className="min-w-0 wrap-anywhere">{field.name}</span>
      {field.typeLabel && (
        <span
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "min-w-0 font-mono text-xs font-medium text-muted-foreground wrap-anywhere",
            // A list of many choices: its first row's dropdown shows them all.
            // Stryker disable next-line all: Tailwind classes are styling, which no test reads.
            field.kind === "list" && "line-clamp-2"
          )}
        >
          {field.typeLabel}
        </span>
      )}
      {note && (
        <span id={noteId} className="text-xs font-medium text-muted-foreground">
          {note}
        </span>
      )}
    </Tag>
  );
}

function FieldRow({
  field,
  path,
  value,
  onChange,
  onValidity,
  controls,
}: {
  field: Field;
  path: readonly string[];
  value: JsonValue | undefined;
  onChange: Change;
  onValidity: Validity;
  controls: FieldControls;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  // The control's name: its path, e.g. "details.due".
  const name = path.join(".");
  const set = (next: JsonValue | undefined) => onChange(path, next);
  const reportValidity = useCallback(
    (valid: boolean) => onValidity(name, valid),
    [onValidity, name]
  );

  if (field.kind === "boolean")
    return (
      <BooleanRow
        field={field}
        name={name}
        noteId={noteId}
        value={value}
        onChange={set}
      />
    );

  if (field.kind === "map") {
    const { map: MapControl } = controls;
    return (
      <div className="flex flex-col gap-1">
        <FieldLabel field={field} />
        <MapControl
          name={name}
          valueTypes={field.valueTypes}
          optional={field.optional}
          description={field.description}
          maxEntries={field.maxEntries}
          value={value}
          onChange={set}
          onValidity={reportValidity}
        />
      </div>
    );
  }

  if (field.kind === "object") {
    const on = value !== undefined && value !== null;
    const entries =
      on && typeof value === "object" && !Array.isArray(value) ? value : {};
    return (
      <fieldset className={groupClass}>
        {field.optional ? (
          <label className="flex min-w-0 cursor-pointer items-baseline gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              aria-label={name}
              checked={on}
              onChange={() => set(on ? undefined : initialValues(field.fields))}
            />
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span className="min-w-0 wrap-anywhere">{field.name}</span>
              <span className="font-mono text-xs font-medium text-muted-foreground">
                object
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                optional
              </span>
            </span>
          </label>
        ) : (
          <legend className="contents">
            <FieldLabel field={field} />
          </legend>
        )}
        {(on || !field.optional) &&
          field.fields.map((child) => (
            <FieldRow
              key={child.name}
              field={child}
              path={[...path, child.name]}
              value={entries[child.name]}
              onChange={onChange}
              onValidity={onValidity}
              controls={controls}
            />
          ))}
      </fieldset>
    );
  }

  if (field.kind === "list") {
    const rows = Array.isArray(value) ? value : [];
    const setRows = (next: JsonValue[]) =>
      set(next.length || !field.optional ? next : undefined);
    return (
      <div className="flex flex-col gap-1">
        <FieldLabel field={labelled(field, rows.length)} />
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <ScalarControl
              field={field.item}
              name={`${name} ${index + 1}`}
              controls={controls}
              value={row}
              onChange={(next) =>
                setRows(
                  rows.map((current, at) =>
                    at === index ? (next ?? "") : current
                  )
                )
              }
            />
            <button
              type="button"
              aria-label={`Remove ${name} ${index + 1}`}
              className={cn(
                // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                "grid size-7.5 flex-none place-items-center rounded-md text-muted-foreground hover:bg-muted",
                focusRing,
                pressableIcon
              )}
              onClick={() => setRows(rows.filter((_, at) => at !== index))}
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          </div>
        ))}
        <button
          type="button"
          aria-label={`Add to ${name}`}
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "h-6 self-start rounded-md border border-dashed px-2 text-xs text-muted-foreground hover:border-ring hover:text-foreground",
            focusRing,
            pressable
          )}
          onClick={() => setRows([...rows, startValue(field.item) ?? ""])}
        >
          + Add
        </button>
      </div>
    );
  }

  const note = noteOf(field, value);
  return (
    <div className="flex flex-col gap-1">
      <FieldLabel field={field} htmlFor={id} noteId={noteId} note={note} />
      <ScalarControl
        field={field}
        id={id}
        describedBy={note ? noteId : undefined}
        name={name}
        value={value}
        onChange={set}
        controls={controls}
      />
    </div>
  );
}

/** A checkbox with its name and type beside it. */
function BooleanRow({
  field,
  name,
  noteId,
  value,
  onChange,
}: {
  field: Field;
  name: string;
  noteId: string;
  value: JsonValue | undefined;
  onChange: (value: JsonValue | undefined) => void;
}) {
  // A box looks the same unticked and left out, so its note tells them apart.
  const note =
    value === undefined
      ? leftOutNote(field)
      : holdsDefault(field, value) && "default";
  // Left out, the tool would take an unticked box as its default.
  const unticked =
    field.optional && field.default === undefined ? undefined : false;
  return (
    <label className="flex min-w-0 items-baseline gap-2 text-xs font-semibold">
      <input
        type="checkbox"
        aria-label={name}
        aria-describedby={note ? noteId : undefined}
        checked={value === true}
        onChange={(event) => onChange(event.target.checked || unticked)}
      />
      {/* The name and its type wrap beside the box. */}
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className="min-w-0 wrap-anywhere">{field.name}</span>
        <span className="font-mono text-xs font-medium text-muted-foreground">
          boolean
        </span>
        {note && (
          <span
            id={noteId}
            className="text-xs font-medium text-muted-foreground"
          >
            {note}
          </span>
        )}
      </span>
    </label>
  );
}

/** The control of a single value: text, a number, a choice or JSON. */
function ScalarControl({
  field,
  id,
  describedBy,
  name,
  value,
  onChange,
  controls: { json: JsonControl },
}: {
  field: Field;
  id?: string;
  describedBy?: string;
  name: string;
  value: JsonValue | undefined;
  onChange: (value: JsonValue | undefined) => void;
  controls: FieldControls;
}) {
  const shared = {
    id,
    "aria-label": name,
    "aria-describedby": describedBy,
    className: inputClass,
  };
  const placeholder = leftOutNote(field);
  switch (field.kind) {
    case "text":
      return (
        <input
          {...shared}
          type={field.inputType}
          placeholder={placeholder}
          value={typeof value === "string" ? value : ""}
          onChange={(event) =>
            onChange(
              event.target.value === "" && field.optional
                ? undefined
                : event.target.value
            )
          }
        />
      );
    case "number":
      return (
        <input
          {...shared}
          type="number"
          step={field.integer ? 1 : "any"}
          placeholder={placeholder}
          value={typeof value === "number" ? String(value) : ""}
          onChange={(event) =>
            onChange(
              event.target.value === "" ? undefined : Number(event.target.value)
            )
          }
        />
      );
    case "choice":
      return (
        <ChoiceControl
          field={field}
          id={id}
          describedBy={describedBy}
          name={name}
          value={value}
          onChange={onChange}
        />
      );
    default:
      return <JsonControl {...shared} value={value} onChange={onChange} />;
  }
}

/** The value of the entry that leaves a dropdown out of the arguments; the others' are their places. */
const NOT_SET = "not-set";

/**
 * A dropdown of a choice's options. Each is known by its place, so two that
 * print the same stay apart and a number, a boolean or null is sent as such.
 */
function ChoiceControl({
  field,
  id,
  describedBy,
  name,
  value,
  onChange,
}: {
  field: Field & { kind: "choice" };
  id?: string;
  describedBy?: string;
  name: string;
  value: JsonValue | undefined;
  onChange: (value: JsonValue | undefined) => void;
}) {
  const index = field.options.findIndex((option) => option === value);
  const noOption =
    // The JSON editor can hold a value that is no option, and Run sends it.
    value === undefined ? "Not set" : `Not an option: ${JSON.stringify(value)}`;
  return (
    <Select
      size="sm"
      value={index === -1 ? NOT_SET : String(index)}
      onValueChange={(chosen) =>
        onChange(chosen === NOT_SET ? undefined : field.options[Number(chosen)])
      }
    >
      <SelectTrigger
        id={id}
        aria-label={name}
        aria-describedby={describedBy}
        className="w-full min-w-0"
      >
        <SelectValue>
          {index === -1 ? noOption : String(field.options[index])}
        </SelectValue>
      </SelectTrigger>
      <SelectContent aria-label={name}>
        {(field.optional || index === -1) && (
          <SelectItem value={NOT_SET}>
            {index === -1 ? noOption : "Not set"}
          </SelectItem>
        )}
        {field.options.map((option, at) => (
          <SelectItem key={at} value={String(at)}>
            {String(option)}
            {/* The way back; while it is chosen, the label says so. */}
            {option === field.default && at !== index && " (default)"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
