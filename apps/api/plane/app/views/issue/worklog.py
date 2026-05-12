# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only

"""Time-tracking endpoints: worklog CRUD and weekly summary."""

import datetime

from django.db import transaction
from django.db.models import F, Sum
from django.db.models.functions import TruncWeek
from rest_framework import status
from rest_framework.response import Response

from plane.app.permissions import ROLE, allow_permission
from plane.app.serializers import IssueWorkLogSerializer
from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember

from .. import BaseAPIView, BaseViewSet


class IssueWorkLogViewSet(BaseViewSet):
    """CRUD for IssueWorkLog scoped to a workspace/project/issue.

    Creating a worklog atomically increments `Issue.spent_duration` by the
    log duration. Deleting a worklog decrements it (clamped to zero). The
    user can still PATCH the issue's `spent_duration` to override the
    accumulated value at any time.
    """

    model = IssueWorkLog
    serializer_class = IssueWorkLogSerializer

    def get_queryset(self):
        return (
            IssueWorkLog.objects.filter(
                workspace__slug=self.kwargs.get("slug"),
                project_id=self.kwargs.get("project_id"),
                issue_id=self.kwargs.get("issue_id"),
            )
            .select_related("logged_by")
            .order_by("-logged_date", "-created_at")
        )

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST])
    def list(self, request, slug, project_id, issue_id):
        worklogs = self.get_queryset()
        # Guests only see their own logs (mirrors the issue.list pattern).
        if ProjectMember.objects.filter(
            workspace__slug=slug,
            project_id=project_id,
            member=request.user,
            role=ROLE.GUEST.value,
            is_active=True,
        ).exists():
            project = Project.objects.get(pk=project_id, workspace__slug=slug)
            if not project.guest_view_all_features:
                worklogs = worklogs.filter(logged_by=request.user)
        serializer = IssueWorkLogSerializer(worklogs, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    def create(self, request, slug, project_id, issue_id):
        issue = Issue.objects.filter(
            workspace__slug=slug, project_id=project_id, pk=issue_id
        ).first()
        if not issue:
            return Response(
                {"error": "Issue not found"}, status=status.HTTP_404_NOT_FOUND
            )

        data = dict(request.data)
        # Accept duration_minutes alias for clarity from clients/MCP.
        if "duration_minutes" in data and "duration" not in data:
            data["duration"] = data.pop("duration_minutes")
        # Default the logged_by to the requester when not provided.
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

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    def partial_update(self, request, slug, project_id, issue_id, pk=None):
        worklog = self.get_queryset().filter(pk=pk).first()
        if not worklog:
            return Response(
                {"error": "Worklog not found"}, status=status.HTTP_404_NOT_FOUND
            )
        # Members may only edit their own entries; admins may edit any.
        is_admin = ProjectMember.objects.filter(
            workspace__slug=slug,
            project_id=project_id,
            member=request.user,
            role=ROLE.ADMIN.value,
            is_active=True,
        ).exists()
        if not is_admin and worklog.logged_by_id != request.user.id:
            return Response(
                {"error": "You can only edit your own worklogs"},
                status=status.HTTP_403_FORBIDDEN,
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
                # Clamp to zero in case the manual spent_duration is now lower
                # than the delta (rare but possible after manual PATCHes).
                Issue.objects.filter(pk=worklog.issue_id).update(
                    spent_duration=F("spent_duration") + delta
                )
                Issue.objects.filter(pk=worklog.issue_id, spent_duration__lt=0).update(
                    spent_duration=0
                )
        return Response(IssueWorkLogSerializer(updated).data, status=status.HTTP_200_OK)

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER])
    def destroy(self, request, slug, project_id, issue_id, pk=None):
        worklog = self.get_queryset().filter(pk=pk).first()
        if not worklog:
            return Response(
                {"error": "Worklog not found"}, status=status.HTTP_404_NOT_FOUND
            )
        is_admin = ProjectMember.objects.filter(
            workspace__slug=slug,
            project_id=project_id,
            member=request.user,
            role=ROLE.ADMIN.value,
            is_active=True,
        ).exists()
        if not is_admin and worklog.logged_by_id != request.user.id:
            return Response(
                {"error": "You can only delete your own worklogs"},
                status=status.HTTP_403_FORBIDDEN,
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


class WorkspaceWeeklyWorkLogReportEndpoint(BaseAPIView):
    """Weekly aggregated worklogs for a workspace.

    GET /workspaces/<slug>/worklogs/weekly/?week_start=YYYY-MM-DD&weeks=4

    Returns a list of buckets grouped by (week, project, user) with the total
    duration in minutes. Without `week_start` the endpoint returns the last
    `weeks` (default 4) full weeks ending today.

    Filters:
        project_id: limit to a single project (uuid)
        user_id: limit to a single user (uuid)
    """

    @allow_permission([ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST], level="WORKSPACE")
    def get(self, request, slug):
        weeks = int(request.GET.get("weeks", 4))
        weeks = max(1, min(weeks, 52))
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
            # Anchor to ISO week (Monday) and look back `weeks` weeks.
            current_monday = today - datetime.timedelta(days=today.weekday())
            start = current_monday - datetime.timedelta(days=7 * (weeks - 1))
            end = current_monday + datetime.timedelta(days=7)

        qs = IssueWorkLog.objects.filter(
            workspace__slug=slug,
            logged_date__gte=start,
            logged_date__lt=end,
        )
        project_id = request.GET.get("project_id")
        if project_id:
            qs = qs.filter(project_id=project_id)
        user_id = request.GET.get("user_id")
        if user_id:
            qs = qs.filter(logged_by_id=user_id)

        # Limit guests to their own data when guest_view_all_features is off.
        guest_memberships = ProjectMember.objects.filter(
            workspace__slug=slug,
            member=request.user,
            role=ROLE.GUEST.value,
            is_active=True,
        ).values_list("project_id", flat=True)
        if guest_memberships:
            qs = qs.filter(logged_by=request.user)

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
