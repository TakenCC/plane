# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only

from django.urls import path

from plane.api.views import (
    IssueWorkLogAPIEndpoint,
    IssueWorkLogDetailAPIEndpoint,
    WorkspaceWeeklyWorkLogReportAPIEndpoint,
)


urlpatterns = [
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/work-items/<uuid:issue_id>/worklogs/",
        IssueWorkLogAPIEndpoint.as_view(http_method_names=["get", "post"]),
        name="work-item-worklog-list",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/work-items/<uuid:issue_id>/worklogs/<uuid:pk>/",
        IssueWorkLogDetailAPIEndpoint.as_view(http_method_names=["get", "patch", "delete"]),
        name="work-item-worklog-detail",
    ),
    path(
        "workspaces/<str:slug>/worklogs/weekly/",
        WorkspaceWeeklyWorkLogReportAPIEndpoint.as_view(http_method_names=["get"]),
        name="workspace-worklog-weekly",
    ),
]
