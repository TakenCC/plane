/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { API_BASE_URL } from "@plane/constants";

import { APIService } from "@/services/api.service";

export type TIssueWorkLog = {
  id: string;
  issue: string;
  logged_by: string;
  logged_by_detail?: {
    id: string;
    first_name: string;
    last_name: string;
    avatar_url: string | null;
    display_name: string;
  };
  duration: number;
  description: string;
  logged_date: string;
  created_at: string;
  updated_at: string;
};

export type TWeeklyReportRow = {
  week_start: string | null;
  project_id: string;
  user_id: string;
  total_minutes: number;
};

export type TWeeklyReport = {
  start: string;
  end: string;
  results: TWeeklyReportRow[];
};

export class IssueWorkLogService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async list(workspaceSlug: string, projectId: string, issueId: string): Promise<TIssueWorkLog[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/${issueId}/worklogs/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async create(
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    data: { duration: number; description?: string; logged_date?: string }
  ): Promise<TIssueWorkLog> {
    return this.post(`/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/${issueId}/worklogs/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async update(
    workspaceSlug: string,
    projectId: string,
    issueId: string,
    worklogId: string,
    data: Partial<{ duration: number; description: string; logged_date: string }>
  ): Promise<TIssueWorkLog> {
    return this.patch(
      `/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/${issueId}/worklogs/${worklogId}/`,
      data
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async remove(workspaceSlug: string, projectId: string, issueId: string, worklogId: string): Promise<void> {
    return this.delete(
      `/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/${issueId}/worklogs/${worklogId}/`
    )
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async weeklyReport(
    workspaceSlug: string,
    options?: { weeks?: number; project_id?: string; user_id?: string; week_start?: string }
  ): Promise<TWeeklyReport> {
    const params = new URLSearchParams();
    if (options?.weeks) params.set("weeks", String(options.weeks));
    if (options?.project_id) params.set("project_id", options.project_id);
    if (options?.user_id) params.set("user_id", options.user_id);
    if (options?.week_start) params.set("week_start", options.week_start);
    const qs = params.toString();
    return this.get(`/api/workspaces/${workspaceSlug}/worklogs/weekly/${qs ? `?${qs}` : ""}`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
