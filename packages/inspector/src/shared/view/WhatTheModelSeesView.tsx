import { useId } from "react";
import { ChevronRightIcon, CodeIcon } from "lucide-react";
import { parse, render } from "sugar-high/core";
import * as json from "sugar-high/lang/json";
import * as typescript from "sugar-high/lang/typescript";

import { cn } from "@ayme-dev/design-system/lib/utils";

import { focusRing } from "./controls";

/** A tool's input schema, as an agent receives it. */
export type ToolSchema = { name: string; inputSchema: unknown };

/**
 * "What the model sees": the Page Object definitions and tool schemas an
 * agent receives, syntax-highlighted. The highlighter's colours come from
 * the --sh-* properties on the Inspector's root.
 */
export function WhatTheModelSeesView({
  definitions,
  schemas,
  open,
  onToggle,
}: {
  /** Page Object definitions, as text. */
  definitions?: string;
  schemas: readonly ToolSchema[];
  /** Whether it shows its content, or only its heading. */
  open: boolean;
  onToggle: () => void;
}) {
  const contentId = useId();
  return (
    <section aria-label="What the model sees" className="mt-4.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={onToggle}
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "mb-2 flex w-full items-center gap-1.5 rounded-sm text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:text-foreground",
          focusRing
        )}
      >
        <ChevronRightIcon
          // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
          className={cn("size-3", open && "rotate-90")}
          aria-hidden
        />
        <CodeIcon className="size-3.5" aria-hidden />
        What the model sees ·{" "}
        <span className="font-normal tracking-normal normal-case">
          {summary(definitions, schemas)}
        </span>
      </button>
      {open && (
        <div id={contentId} className="grid gap-2.5">
          {definitions && (
            <Code
              code={definitions}
              language="typescript"
              label="Page object definitions"
            />
          )}
          {schemas.map((schema) => (
            <div key={schema.name} className="grid gap-1">
              <div className="font-mono text-xs font-semibold">
                {schema.name}
              </div>
              <Code
                code={JSON.stringify(schema.inputSchema, null, 2)}
                language="json"
                label={`${schema.name} input schema`}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Stryker disable next-line ObjectLiteral: syntax highlighting is styling, which no test reads.
const languages = { typescript, json };

function Code({
  code,
  language,
  label,
}: {
  code: string;
  language: keyof typeof languages;
  label: string;
}) {
  return (
    <pre
      aria-label={label}
      className="max-h-96 overflow-auto rounded-lg bg-muted px-3 py-2.5 font-mono text-xs leading-relaxed"
    >
      {/* sugar-high escapes the code it renders. */}
      <code
        dangerouslySetInnerHTML={{
          __html: render(parse(code, languages[language])),
        }}
      />
    </pre>
  );
}

function summary(
  definitions: string | undefined,
  schemas: readonly ToolSchema[]
) {
  const parts: string[] = [];
  if (definitions) parts.push("definition");
  if (schemas.length > 0)
    parts.push(
      `${schemas.length} tool ${schemas.length === 1 ? "schema" : "schemas"}`
    );
  return parts.join(" and ") || "nothing";
}
