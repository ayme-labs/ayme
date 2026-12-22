import * as z from "zod/mini";

import type { Modifier } from "./pageRules";

// What a page hands the adapter's page functions, and the types of it. Any
// script of the page can call those functions, with anything, so a value is
// taken only in the shape the adapter's own in-page code sends: another
// would throw in Node later, where nothing catches it, or hold the page's
// inputs back for good, as a number the gate counts by that is no number.

/** The gate numbers the inputs a document told of from 1. */
const SeqSchema = z.int().check(z.positive());
const ModifiersSchema = z.readonly(
  z.array(z.enum(["Alt", "Control", "Meta", "Shift"] satisfies Modifier[]))
);
/** The document it was held in. */
const DocumentSchema = z.string();

const HeldClickSchema = z.readonly(
  z.object({ document: DocumentSchema, seq: SeqSchema })
);

/** An element as the gate names a pressed one (`elementName`). */
const PressedElementSchema = z.readonly(
  z.object({
    role: z.nullable(z.string()),
    name: z.string(),
    text: z.optional(z.string()),
  })
);

const HeldByPageSchema = z.union([
  z.readonly(
    z.object({
      kind: z.literal("click"),
      seq: SeqSchema,
      /** Where it was, in its own document's viewport. */
      x: z.number(),
      y: z.number(),
      /** The click's count: 2 for the second click of a double click, 0 for
       * one from the keyboard. */
      detail: z.int().check(z.nonnegative()),
      /** The button, the left one when it is not said. */
      button: z.optional(z.enum(["right", "middle"])),
      modifiers: ModifiersSchema,
      document: DocumentSchema,
      /** It was not held: it reached the page untouched, and is only told
       * of (`clickUntouched`). */
      untouched: z.boolean(),
    })
  ),
  z.readonly(
    z.object({
      kind: z.literal("key"),
      seq: SeqSchema,
      /** Typing, as opposed to a key press Playwright records as a press. */
      typing: z.boolean(),
      /** It went to the document itself: no element had focus. */
      nothingFocused: z.boolean(),
      key: z.string(),
      code: z.string(),
      keyCode: z.int().check(z.nonnegative()),
      /** It types the character its `key` is (`givesCharacter`). */
      character: z.boolean(),
      modifiers: ModifiersSchema,
      document: DocumentSchema,
    })
  ),
]);

const PressByPageSchema = z.union([
  // A press of the left button, told as it reaches the page, before the
  // page acts on it (#1529). Nothing is held: it says what was pressed, in
  // case no click follows.
  z.readonly(
    z.object({
      kind: z.literal("press"),
      /** The number the document gave the press. */
      press: SeqSchema,
      /** The pressed element and those above it, nearest first. */
      elements: z.readonly(z.array(PressedElementSchema)),
      modifiers: ModifiersSchema,
      document: DocumentSchema,
    })
  ),
  // The press of this number ended with no click on the element pressed:
  // its release came with none, the browser cancelled it, or the click went
  // to an element above it.
  z.readonly(
    z.object({
      kind: z.literal("pressOnly"),
      press: SeqSchema,
      /** The number the gate gave it among the inputs it told of: it holds
       * what follows it from now on. */
      seq: SeqSchema,
      document: DocumentSchema,
      /** A click the browser gave to an element above the one pressed
       * reached the page untouched, with this count (#1552): Playwright
       * reports it, and its report is of no input. */
      click: z.optional(z.readonly(z.object({ detail: z.number() }))),
    })
  ),
  // That click, told of under this number, never reached Playwright's
  // recorder: a listener of the page stopped it first, so no report of it
  // comes.
  z.readonly(
    z.object({
      kind: z.literal("strayUnreported"),
      seq: SeqSchema,
      document: DocumentSchema,
    })
  ),
]);

const InputNoteSchema = z.readonly(
  z.object({
    type: z.string(),
    /** From the element the input acted on, as Playwright's selector names
     * it, up: the refs Playwright's recorder gave each, null where it gave
     * none. */
    chain: z.readonly(z.array(z.nullable(z.string()))),
    /** The ref of the element under the pointer, which Playwright's report
     * names as its ref: it says which report this is the note of. */
    under: z.nullable(z.string()),
    /** The click the gate told of that the event is, as it sent a held
     * one on or let one through untouched; null for an event that is no
     * such click's, as the release of a right-click. */
    held: z.nullable(HeldClickSchema),
  })
);

/** What a page tells of an input it held back, or of a click it let reach
 * the page untouched. */
export type HeldByPage = z.infer<typeof HeldByPageSchema>;

/** What a page tells of a press of the left button, and of one no click
 * came of. */
export type PressByPage = z.infer<typeof PressByPageSchema>;

/** What a document's target watch tells of an input: the event, the refs
 * of the element it acted on and its ancestors, nearest first, the ref of
 * the element under the pointer, and the held click the event is. */
export type InputNote = z.infer<typeof InputNoteSchema>;

/** The input the gate held, or the press, as it tells of one; undefined
 * for anything else. Only the fields the schema names are kept. */
export const heldByPageIn = (
  value: unknown
): HeldByPage | PressByPage | undefined =>
  z.union([HeldByPageSchema, PressByPageSchema]).safeParse(value).data;

/** The note of an input's target, as the target watch tells of one;
 * undefined for anything else. Only the fields the schema names are kept. */
export const inputNoteIn = (value: unknown): InputNote | undefined =>
  InputNoteSchema.safeParse(value).data;
