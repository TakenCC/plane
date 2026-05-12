/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import { useEffect, useRef, useState } from "react";
import { Clock, Timer } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { Input } from "@plane/ui";
import { Tooltip } from "@plane/propel/tooltip";
import { cn } from "@plane/utils";
import { formatMinutesCompact, hoursStringToMinutes, minutesToHoursString } from "./duration.helpers";

type DurationVariant = "estimated" | "spent";

type Props = {
  value: number | null | undefined;
  onChange: (minutes: number | null) => void | Promise<void>;
  disabled?: boolean;
  variant?: DurationVariant;
  placeholderTooltip?: string;
  className?: string;
};

/**
 * Inline editable duration field that matches Plane property cells (no border in
 * read-state, focus border on edit). Stores minutes; user types hours.
 */
export const DurationInput = observer(function DurationInput(props: Props) {
  const { value, onChange, disabled = false, variant = "estimated", placeholderTooltip, className } = props;

  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(minutesToHoursString(value));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(minutesToHoursString(value));
  }, [value, editing]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const Icon = variant === "spent" ? Timer : Clock;

  const commit = async () => {
    const next = hoursStringToMinutes(draft);
    setEditing(false);
    if (next === (value ?? null)) return;
    await onChange(next);
  };

  if (editing && !disabled) {
    return (
      <div className={cn("flex h-7 items-center gap-1.5 rounded-sm border border-subtle bg-surface-1 px-2", className)}>
        <Icon className="h-3 w-3 text-placeholder" strokeWidth={2} />
        <Input
          ref={inputRef}
          type="number"
          min={0}
          step={0.25}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              setDraft(minutesToHoursString(value));
              setEditing(false);
            }
          }}
          className="h-5! w-14! border-0! bg-transparent! p-0! text-right text-13 focus:ring-0!"
          mode="true-transparent"
        />
        <span className="text-11 text-placeholder">h</span>
      </div>
    );
  }

  const displayValue = formatMinutesCompact(value ?? null);
  const isEmpty = value == null || value <= 0;

  return (
    <Tooltip
      tooltipContent={placeholderTooltip ?? t("time_tracking.estimated")}
      disabled={disabled}
      renderByDefault={false}
    >
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setEditing(true)}
        className={cn(
          "flex h-7 max-w-full items-center gap-1.5 rounded-sm border-[0.5px] border-transparent px-2 text-13 transition-colors",
          "hover:border-strong hover:bg-layer-1",
          {
            "text-placeholder": isEmpty,
            "text-secondary": !isEmpty,
            "cursor-not-allowed opacity-60 hover:border-transparent hover:bg-transparent": disabled,
          },
          className
        )}
      >
        <Icon className="h-3 w-3 shrink-0 text-placeholder" strokeWidth={2} />
        <span className="truncate">{displayValue}</span>
      </button>
    </Tooltip>
  );
});
