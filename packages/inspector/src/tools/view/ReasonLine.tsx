import { BanIcon } from "lucide-react";

/** Why the session would refuse a call, on the `item` it names if any. */
export function ReasonLine({
  reason,
  item,
}: {
  reason: string;
  item?: string;
}) {
  return (
    <p
      role="note"
      aria-label="Why it is unavailable"
      className="m-0 flex items-start gap-1.5 text-xs text-muted-foreground"
    >
      <BanIcon className="mt-0.5 size-3.5 flex-none" aria-hidden />
      <span className="min-w-0 wrap-anywhere">
        {item && (
          <span className="font-mono font-semibold text-foreground">
            {item}{" "}
          </span>
        )}
        {reason}
      </span>
    </p>
  );
}
