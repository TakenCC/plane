# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only

"""Contract tests for time-tracking endpoints (estimated/spent + worklogs)."""

import datetime

import pytest
from rest_framework import status

from plane.db.models import Issue, IssueWorkLog, Project, ProjectMember, State


@pytest.fixture
def project(db, workspace, create_user):
    p = Project.objects.create(
        name="Time Tracked Project",
        identifier="TTP",
        workspace=workspace,
        created_by=create_user,
    )
    ProjectMember.objects.create(project=p, member=create_user, role=20, is_active=True)
    State.objects.create(
        project=p,
        workspace=workspace,
        name="Backlog",
        color="#000",
        sequence=1,
        group="backlog",
        default=True,
    )
    return p


@pytest.fixture
def issue(db, project, workspace, create_user):
    return Issue.objects.create(
        project=project,
        workspace=workspace,
        name="Issue with time",
        created_by=create_user,
        updated_by=create_user,
        estimated_duration=120,
    )


def issue_url(slug, project_id, issue_id):
    return f"/api/v1/workspaces/{slug}/projects/{project_id}/work-items/{issue_id}/"


def worklog_url(slug, project_id, issue_id):
    return f"/api/v1/workspaces/{slug}/projects/{project_id}/work-items/{issue_id}/worklogs/"


def weekly_url(slug):
    return f"/api/v1/workspaces/{slug}/worklogs/weekly/"


@pytest.mark.contract
@pytest.mark.django_db
class TestIssueTimeFields:
    def test_issue_returns_time_fields(self, api_key_client, workspace, project, issue):
        resp = api_key_client.get(issue_url(workspace.slug, project.id, issue.id))
        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["estimated_duration"] == 120
        assert resp.data["spent_duration"] == 0

    def test_patch_estimated_and_spent_manually(
        self, api_key_client, workspace, project, issue
    ):
        resp = api_key_client.patch(
            issue_url(workspace.slug, project.id, issue.id),
            {"estimated_duration": 240, "spent_duration": 90},
            format="json",
        )
        assert resp.status_code in (status.HTTP_200_OK, status.HTTP_204_NO_CONTENT)
        issue.refresh_from_db()
        assert issue.estimated_duration == 240
        assert issue.spent_duration == 90


@pytest.mark.contract
@pytest.mark.django_db
class TestIssueWorkLogEndpoints:
    def test_post_worklog_increments_spent(
        self, api_key_client, workspace, project, issue
    ):
        resp = api_key_client.post(
            worklog_url(workspace.slug, project.id, issue.id),
            {"duration_minutes": 45, "description": "wrote tests"},
            format="json",
        )
        assert resp.status_code == status.HTTP_201_CREATED, resp.data
        assert resp.data["duration"] == 45
        issue.refresh_from_db()
        assert issue.spent_duration == 45

    def test_delete_worklog_decrements_spent(
        self, api_key_client, workspace, project, issue, create_user
    ):
        wl = IssueWorkLog.objects.create(
            project=project,
            workspace=workspace,
            issue=issue,
            logged_by=create_user,
            duration=30,
            logged_date=datetime.date.today(),
            created_by=create_user,
            updated_by=create_user,
        )
        Issue.objects.filter(pk=issue.pk).update(spent_duration=30)

        resp = api_key_client.delete(
            worklog_url(workspace.slug, project.id, issue.id) + f"{wl.id}/"
        )
        assert resp.status_code == status.HTTP_204_NO_CONTENT
        issue.refresh_from_db()
        assert issue.spent_duration == 0

    def test_list_worklogs_filtered_by_issue(
        self, api_key_client, workspace, project, issue, create_user
    ):
        for d in (15, 25, 50):
            IssueWorkLog.objects.create(
                project=project,
                workspace=workspace,
                issue=issue,
                logged_by=create_user,
                duration=d,
                logged_date=datetime.date.today(),
                created_by=create_user,
                updated_by=create_user,
            )
        resp = api_key_client.get(worklog_url(workspace.slug, project.id, issue.id))
        assert resp.status_code == status.HTTP_200_OK
        assert len(resp.data) == 3
        assert sum(item["duration"] for item in resp.data) == 90


@pytest.mark.contract
@pytest.mark.django_db
class TestWeeklyReport:
    def test_weekly_aggregation(
        self, api_key_client, workspace, project, issue, create_user
    ):
        today = datetime.date.today()
        for d, days_ago in [(20, 0), (40, 1), (10, 2)]:
            IssueWorkLog.objects.create(
                project=project,
                workspace=workspace,
                issue=issue,
                logged_by=create_user,
                duration=d,
                logged_date=today - datetime.timedelta(days=days_ago),
                created_by=create_user,
                updated_by=create_user,
            )

        resp = api_key_client.get(weekly_url(workspace.slug))
        assert resp.status_code == status.HTTP_200_OK
        assert len(resp.data["results"]) >= 1
        total = sum(row["total_minutes"] for row in resp.data["results"])
        assert total == 70

    def test_weekly_filter_by_project(
        self, api_key_client, workspace, project, issue, create_user
    ):
        IssueWorkLog.objects.create(
            project=project,
            workspace=workspace,
            issue=issue,
            logged_by=create_user,
            duration=15,
            logged_date=datetime.date.today(),
            created_by=create_user,
            updated_by=create_user,
        )
        resp = api_key_client.get(
            weekly_url(workspace.slug) + f"?project_id={project.id}"
        )
        assert resp.status_code == status.HTTP_200_OK
        assert len(resp.data["results"]) == 1
        assert resp.data["results"][0]["total_minutes"] == 15
