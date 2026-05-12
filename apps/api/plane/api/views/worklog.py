# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only

"""Public REST endpoints for time tracking. Authenticated via X-Api-Key.

These endpoints are the surface used by the MCP server (or any external
client) to read/write worklogs and pull weekly summaries.
"""

import datetime

from django.db import transaction
from django.db.models import F, Sum
from django.db.models.functions import TruncWeek
from rest_framework import status
from rest_framework.response import Response

from plane.app.serializers import IssueWorkLogSerializer
from plane.app.permissions import ProjectEntityPermission
from plane.db.models import Issue, IssueWorkLog, ProjectMember, WorkspaceMember

from .base import BaseAPIView


class IssueWorkLogAPIEndpoint(BaseAPIView):
    """List/create worklogs for a single work item via the public API.

    `POST` body:
        {"duration": 30, "description": "...", "logged_date": "2026-05-11"}
        or {"duration_minutes": 30, ...}

    Creating a worklog atomically increments `Issue.spent_duration`.
    """

    permission_classes = [ProjectEntityPermission]
    serializer_class = IssueWorkLogSerializer

    def get_queryset(self):
        return IssueWorkLog.objects.filter(
            workspace__slug=self.kwargs.get("slug"),
            project_id=self.kwargs.get("project_id"),
            issue_id=self.kwargs.get("issue_id"),
        ).select_related("logged_by")

    def get(self, request, slug, project_id, issue_id):
        worklogs = self.get_queryset().order_by("-logged_date", "-created_at")
        serializer = IssueWorkLogSerializer(worklogs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request, slug, project_id, issue_id):
        issue = Issue.objects.filter(
            workspace__slug=slug, project_id=project_id, pk=issue_id
        ).first()
        if not issue:
            return Response(
                {"error": "Work item not found"}, status=status.HTTP_404_NOT_FOUND
            )

        data = dict(request.data)
        if "duration_minutes" in data and "duration" not in data:
            data["duration"] = data.pop("duration_minutes")
        data.setdefault("logged_by", request.user.id)

        serializer = IssueWorkLogSerializer(data=data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            worklog = serializer.save(
                project_id=project_id,
                workspace_id=issue.workspace_id,
                issue=issue,
            )
            Issue.objects.filter(pk=issue.pk).update(
                spent_duration=F("spent_duration") + worklog.duration
            )
        return Response(
            IssueWorkLogSerializer(worklog).data, status=status.HTTP_201_CREATED
        )


class IssueWorkLogDetailAPIEndpoint(BaseAPIView):
    """Edit/delete a single worklog via the public API."""

    permission_classes = [ProjectEntityPermission]
    serializer_class = IssueWorkLogSerializer

    def _get_worklog(self, slug, project_id, issue_id, pk):
        return IssueWorkLog.objects.filter(
            workspace__slug=slug,
            project_id=project_id,
            issue_id=issue_id,
            pk=pk,
        ).first()

    def get(self, request, slug, project_id, issue_id, pk):
        worklog = self._get_worklog(slug, project_id, issue_id, pk)
        if not worklog:
            return Response(
                {"error": "Worklog not found"}, status=status.HTTP_404_NOT_FOUND
            )
        return Response(IssueWorkLogSerializer(worklog).data, status=status.HTTP_200_OK)

    def patch(self, request, slug, project_id, issue_id, pk):
        worklog = self._get_worklog(slug, project_id, issue_id, pk)
        if not worklog:
            return Response(
                {"error": "Worklog not found"}, status=status.HTTP_404_NOT_FOUND
            )
        data = dict(request.data)
        if "duration_minutes" in data and "duration" not in data:
            data["duration"] = data.pop("duration_minutes")

        serializer = IssueWorkLogSerializer(worklog, data=data, partial=True)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            old_duration = worklog.duration
            updated = serializer.save()
            delta = updated.duration - old_duration
            if delta:
                Issue.objects.filter(pk=worklog.issue_id).update(
                    spent_duration=F("spent_duration") + delta
                )
                Issue.objects.filter(pk=worklog.issue_id, spent_duration__lt=0).update(
                    spent_duration=0
                )
        return Response(IssueWorkLogSerializer(updated).data, status=status.HTTP_200_OK)

    def delete(self, request, slug, project_id, issue_id, pk):
        worklog = self._get_worklog(slug, project_id, issue_id, pk)
        if not worklog:
            return Response(
                {"error": "Worklog not found"}, status=status.HTTP_404_NOT_FOUND
            )
        with transaction.atomic():
            duration = worklog.duration
            issue_id_v = worklog.issue_id
            worklog.delete()
            Issue.objects.filter(pk=issue_id_v).update(
                spent_duration=F("spent_duration") - duration
            )
            Issue.objects.filter(pk=issue_id_v, spent_duration__lt=0).update(
                spent_duration=0
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class WorkspaceWeeklyWorkLogReportAPIEndpoint(BaseAPIView):
    """Public weekly summary endpoint. Returns minutes grouped by week, project and user."""

    def get(self, request, slug):
        if not WorkspaceMember.objects.filter(
            workspace__slug=slug, member=request.user, is_active=True
        ).exists():
            return Response(
                {"error": "You do not have access to this workspace"},
                status=status.HTTP_403_FORBIDDEN,
            )

        try:
            weeks = max(1, min(int(request.GET.get("weeks", 4)), 52))
        except (TypeError, ValueError):
            return Response(
                {"error": "weeks must be an integer"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        today = datetime.date.today()
        week_start_param = request.GET.get("week_start")
        if week_start_param:
            try:
                start = datetime.date.fromisoformat(week_start_param)
            except ValueError:
                return Response(
                    {"error": "week_start must be YYYY-MM-DD"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            end = start + datetime.timedelta(days=7 * weeks)
        else:
            current_monday = today - datetime.timedelta(days=today.weekday())
            start = current_monday - datetime.timedelta(days=7 * (weeks - 1))
            end = current_monday + datetime.timedelta(days=7)

        qs = IssueWorkLog.objects.filter(
            workspace__slug=slug, logged_date__gte=start, logged_date__lt=end
        )
        project_id = request.GET.get("project_id")
        if project_id:
            qs = qs.filter(project_id=project_id)
        user_id = request.GET.get("user_id")
        if user_id:
            qs = qs.filter(logged_by_id=user_id)

        rows = (
            qs.annotate(week=TruncWeek("logged_date"))
            .values("week", "project_id", "logged_by_id")
            .annotate(total_minutes=Sum("duration"))
            .order_by("-week", "project_id", "logged_by_id")
        )

        return Response(
            {
                "start": start.isoformat(),
                "end": end.isoformat(),
                "results": [
                    {
                        "week_start": row["week"].isoformat() if row["week"] else None,
                        "project_id": str(row["project_id"]),
                        "user_id": str(row["logged_by_id"]),
                        "total_minutes": row["total_minutes"] or 0,
                    }
                    for row in rows
                ],
            },
            status=status.HTTP_200_OK,
        )
