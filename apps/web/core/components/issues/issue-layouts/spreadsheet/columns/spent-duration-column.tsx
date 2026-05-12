/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
import type { TIssue } from "@plane/types";
import { useTranslation } from "@plane/i18n";
import { DurationInput } from "@/components/issues/worklog/duration-input";

type Props = {
  issue: TIssue;
  onClose: () => void;
  onChange: (issue: TIssue, data: Partial<TIssue>, updates: any) => void;
  disabled: boolean;
};

export const SpreadsheetSpentDurationColumn = observer(function SpreadsheetSpentDurationColumn(props: Props) {
  const { issue, onChange, disabled, onClose } = props;
  const { t } = useTranslation();
  return (
    <div className="flex h-11 items-center border-b-[0.5px] border-subtle px-page-x group-[.selected-issue-row]:bg-accent-primary/5 group-[.selected-issue-row]:hover:bg-accent-primary/10">
      <DurationInput
        value={issue.spent_duration ?? null}
        variant="spent"
        disabled={disabled}
        placeholderTooltip={t("time_tracking.spent")}
        onChange={async (minutes) => {
          const next = minutes ?? 0;
          await onChange(issue, { spent_duration: next } as Partial<TIssue>, {
            changed_property: "spent_duration",
            change_details: next,
          });
          onClose();
        }}
      />
    </div>
  );
});
