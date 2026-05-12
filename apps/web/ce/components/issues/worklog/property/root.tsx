/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 *
 * Sidebar / peek-overview time-tracking property for a work item.
 *
 * Layout follows the rest of the sidebar properties:
 *   - One `SidebarPropertyListItem` row for "Estimated"
 *   - One `SidebarPropertyListItem` row for "Spent" with an inline progress bar
 *   - A timer (Start / Stop) backed by the global `timerStore` so it survives
 *     navigation and reload
 *   - A collapsible "Log time manually" form
 *   - A list of recent logs
 */

import { observer } from "mobx-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Clock, Play, Square, Timer, Trash2 } from "lucide-react";
import { useTranslation } from "@plane/i18n";
import { Button, Input } from "@plane/ui";
import { Tooltip } from "@plane/propel/tooltip";
import type { TIssue } from "@plane/types";
import { cn } from "@plane/utils";

import { DurationInput } from "@/components/issues/worklog/duration-input";
import { formatMinutes, hoursStringToMinutes } from "@/components/issues/worklog/duration.helpers";
import { SidebarPropertyListItem } from "@/components/common/layout/sidebar/property-list-item";
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useTimer } from "@/hooks/store/use-timer";
import { IssueWorkLogService, type TIssueWorkLog } from "@/services/issue/issue_worklog.service";

const worklogService = new IssueWorkLogService();

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  disabled: boolean;
};

const ProgressBar = ({ spent, estimated }: { spent: number; estimated: number | null }) => {
  if (!estimated || estimated <= 0) return null;
  const pct = Math.min(100, Math.round((spent / estimated) * 100));
  const overdue = pct >= 100;
  return (
    <div className="flex w-full flex-col gap-0.5">
      <div className="h-1 w-full overflow-hidden rounded-full bg-layer-2">
        <div
          className={cn("h-full rounded-full transition-all", overdue ? "bg-danger-strong" : "bg-accent-strong")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between text-11 text-tertiary">
        <span>{`${formatMinutes(spent)} / ${formatMinutes(estimated)}`}</span>
        <span>{pct}%</span>
      </div>
    </div>
  );
};

const ManualLogForm = observer(function ManualLogForm(props: {
  disabled: boolean;
  onCreate: (minutes: number, description: string) => Promise<void>;
}) {
  const { disabled, onCreate } = props;
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const minutes = hoursStringToMinutes(duration);
    if (!minutes || minutes <= 0) return;
    setBusy(true);
    try {
      await onCreate(minutes, description);
      setDuration("");
      setDescription("");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (disabled) return null;

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1 text-body-xs-regular text-tertiary hover:text-secondary"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        {t("time_tracking.log.add_manual")}
      </button>
      {open && (
        <div className="flex flex-col gap-2 rounded-md border border-subtle bg-layer-1 p-2">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              step={0.25}
              placeholder={t("time_tracking.log.duration_placeholder")}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-20! text-right text-13"
              inputSize="xs"
            />
            <span className="text-11 text-placeholder">h</span>
            <Input
              type="text"
              placeholder={t("time_tracking.log.description_placeholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="flex-1! text-13"
              inputSize="xs"
            />
          </div>
          <div className="flex justify-end">
            <Button variant="primary" size="sm" onClick={submit} disabled={busy || !duration}>
              {t("time_tracking.log.add")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
});

export const IssueWorklogProperty = observer(function IssueWorklogProperty(props: Props) {
  const { workspaceSlug, projectId, issueId, disabled } = props;
  const { t } = useTranslation();

  const {
    issue: { getIssueById },
    updateIssue,
  } = useIssueDetail();
  const issue = getIssueById(issueId) as TIssue | undefined;
  const timer = useTimer();

  const [worklogs, setWorklogs] = useState<TIssueWorkLog[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshWorklogs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await worklogService.list(workspaceSlug, projectId, issueId);
      setWorklogs(list);
    } catch {
      /* keep last good list */
    } finally {
      setLoading(false);
    }
  }, [workspaceSlug, projectId, issueId]);

  useEffect(() => {
    refreshWorklogs();
  }, [refreshWorklogs]);

  const persistField = useCallback(
    async (field: "estimated_duration" | "spent_duration", value: number | null) => {
      try {
        await updateIssue(workspaceSlug, projectId, issueId, {
          [field]: value,
        } as Partial<TIssue>);
      } catch {
        /* optimistic */
      }
    },
    [workspaceSlug, projectId, issueId, updateIssue]
  );

  const onCreateLog = useCallback(
    async (minutes: number, description: string) => {
      try {
        await worklogService.create(workspaceSlug, projectId, issueId, {
          duration: minutes,
          description,
          logged_date: new Date().toISOString().slice(0, 10),
        });
        await refreshWorklogs();
      } catch {
        /* ignore */
      }
    },
    [workspaceSlug, projectId, issueId, refreshWorklogs]
  );

  const onDeleteLog = useCallback(
    async (id: string) => {
      try {
        await worklogService.remove(workspaceSlug, projectId, issueId, id);
        await refreshWorklogs();
      } catch {
        /* ignore */
      }
    },
    [workspaceSlug, projectId, issueId, refreshWorklogs]
  );

  const isThisTimerRunning = timer.isRunningFor(issueId);
  const isAnotherTimerRunning = timer.isRunning && !isThisTimerRunning;
  const elapsed = isThisTimerRunning ? timer.elapsedMinutes : 0;

  const onStartTimer = () => {
    timer.start({
      workspaceSlug,
      projectId,
      issueId,
      identifier: issue?.sequence_id != null ? `#${issue.sequence_id}` : null,
    });
  };

  const onStopTimer = async () => {
    const finished = timer.stop();
    if (!finished) return;
    const minutes = Math.max(0, Math.floor((Date.now() - finished.startedAt) / 60_000));
    if (minutes <= 0) return;
    await onCreateLog(minutes, t("time_tracking.timer.running"));
  };

  const estimatedMinutes = issue?.estimated_duration ?? null;
  const spentMinutes = issue?.spent_duration ?? 0;

  const recent = useMemo(() => worklogs.slice(0, 5), [worklogs]);

  return (
    <div className="flex flex-col gap-2.5 pt-2.5">
      <SidebarPropertyListItem icon={Clock} label={t("time_tracking.estimated")}>
        <DurationInput
          value={estimatedMinutes}
          onChange={(m) => persistField("estimated_duration", m)}
          disabled={disabled}
          variant="estimated"
          placeholderTooltip={t("time_tracking.estimated")}
          className="h-7.5"
        />
      </SidebarPropertyListItem>

      <SidebarPropertyListItem
        icon={Timer}
        label={t("time_tracking.spent")}
        childrenClassName="flex-col items-stretch! gap-1.5"
      >
        <DurationInput
          value={spentMinutes}
          onChange={(m) => persistField("spent_duration", m ?? 0)}
          disabled={disabled}
          variant="spent"
          placeholderTooltip={t("time_tracking.spent")}
          className="h-7.5 self-start"
        />
        <ProgressBar spent={spentMinutes} estimated={estimatedMinutes} />
      </SidebarPropertyListItem>

      {!disabled && (
        <div className="flex items-center gap-2 pl-32">
          {isThisTimerRunning ? (
            <>
              <span className="bg-danger-soft text-danger-strong inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-11 font-medium">
                <span className="bg-danger-strong size-1.5 animate-pulse rounded-full" />
                {formatMinutes(elapsed)}
              </span>
              <Button variant="danger" size="sm" prependIcon={<Square className="size-3" />} onClick={onStopTimer}>
                {t("time_tracking.timer.stop")}
              </Button>
            </>
          ) : (
            <Tooltip
              tooltipContent={
                isAnotherTimerRunning
                  ? t("time_tracking.timer.running_on", {
                      identifier: timer.active?.identifier ?? "another work item",
                    })
                  : t("time_tracking.timer.start")
              }
              renderByDefault={false}
            >
              <Button
                variant="neutral-primary"
                size="sm"
                prependIcon={<Play className="size-3" />}
                onClick={onStartTimer}
              >
                {t("time_tracking.timer.start")}
              </Button>
            </Tooltip>
          )}
        </div>
      )}

      <div className="pl-32">
        <ManualLogForm disabled={disabled} onCreate={onCreateLog} />
      </div>

      <div className="flex flex-col gap-1 pl-32">
        <div className="flex items-center justify-between">
          <span className="text-body-xs-regular text-tertiary">{t("time_tracking.log.recent")}</span>
          {loading && <span className="text-11 text-placeholder">…</span>}
        </div>
        {recent.length === 0 ? (
          <div className="text-body-xs-regular text-placeholder">{t("time_tracking.log.empty")}</div>
        ) : (
          <ul className="flex flex-col gap-1">
            {recent.map((wl) => (
              <li
                key={wl.id}
                className="group flex items-center justify-between gap-2 rounded-sm border border-subtle bg-layer-1 px-2 py-1 text-13"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <Timer className="size-3 shrink-0 text-placeholder" />
                  <span className="font-medium text-secondary">{formatMinutes(wl.duration)}</span>
                  <span className="truncate text-11 text-tertiary">
                    {wl.logged_by_detail?.display_name ?? "user"}
                    {wl.description ? ` · ${wl.description}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-11 text-placeholder">
                  <span>{wl.logged_date}</span>
                  {!disabled && (
                    <Tooltip tooltipContent={t("time_tracking.log.delete")} renderByDefault={false}>
                      <button
                        type="button"
                        onClick={() => onDeleteLog(wl.id)}
                        className="hover:text-danger-strong opacity-0 transition-opacity group-hover:opacity-100"
                        aria-label={t("time_tracking.log.delete")}
                      >
                        <Trash2 className="size-3" />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
