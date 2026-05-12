/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 *
 * Tiny pill rendered in the global app header that surfaces the running timer
 * (if any). Clicking it navigates to the work item the timer is running for.
 */

import { observer } from "mobx-react";
import { Timer } from "lucide-react";
import { useNavigate } from "react-router";
import { useTranslation } from "@plane/i18n";
import { Tooltip } from "@plane/propel/tooltip";
import { cn } from "@plane/utils";

import { formatMinutes } from "@/components/issues/worklog/duration.helpers";
import { useTimer } from "@/hooks/store/use-timer";

export const TimerRunningIndicator = observer(function TimerRunningIndicator() {
  const timer = useTimer();
  const { t } = useTranslation();
  const navigate = useNavigate();

  if (!timer.isRunning || !timer.active) return null;

  const { workspaceSlug, projectId, issueId, identifier } = timer.active;
  const elapsed = timer.elapsedMinutes;

  const goToIssue = () => {
    navigate(`/${workspaceSlug}/projects/${projectId}/issues/${issueId}`);
  };

  return (
    <Tooltip tooltipContent={t("time_tracking.timer.open_issue")} renderByDefault={false}>
      <button
        type="button"
        onClick={goToIssue}
        className={cn(
          "bg-danger-soft text-danger-strong inline-flex h-7 items-center gap-1.5 rounded-full border border-danger-strong/40 px-2.5 text-13 font-medium",
          "hover:bg-danger-soft/80 transition-colors"
        )}
        aria-label={t("time_tracking.timer.running")}
      >
        <span className="bg-danger-strong size-1.5 animate-pulse rounded-full" />
        <Timer className="size-3.5" strokeWidth={2.25} />
        <span className="font-mono">{formatMinutes(elapsed)}</span>
        {identifier && <span className="text-11 opacity-80">{identifier}</span>}
      </button>
    </Tooltip>
  );
});
