"""Support playlist tasks and per-video completion.

Revision ID: 022_youtube_playlist_tasks
Revises: 021_community_chat_48_hour_retention
Create Date: 2026-12-23
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "022_youtube_playlist_tasks"
down_revision = "021_community_chat_48_hour_retention"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TYPE task_resource_type ADD VALUE IF NOT EXISTS 'playlist'"
    )
    op.add_column(
        "task_completions",
        sa.Column("submission_video_id", sa.String(length=100), nullable=True),
    )
    op.drop_constraint(
        "uq_task_student_completion", "task_completions", type_="unique"
    )
    op.create_index(
        "uq_task_student_video_completion",
        "task_completions",
        ["task_id", "student_id", "submission_video_id"],
        unique=True,
    )
    op.create_index(
        "uq_task_student_nonvideo_completion",
        "task_completions",
        ["task_id", "student_id"],
        unique=True,
        postgresql_where=sa.text("submission_video_id IS NULL"),
    )
    op.create_table(
        "task_playlist_video_progress",
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tasks.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "student_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("video_id", sa.String(length=100), primary_key=True),
        sa.Column("progress_percent", sa.Float(), nullable=False, server_default="0"),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "progress_percent >= 0 AND progress_percent <= 100",
            name="ck_task_playlist_video_progress_percent",
        ),
    )
    op.create_index(
        "ix_task_playlist_video_progress_student_id",
        "task_playlist_video_progress",
        ["student_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_task_playlist_video_progress_student_id",
        table_name="task_playlist_video_progress",
    )
    op.drop_table("task_playlist_video_progress")
    op.execute(
        "DELETE FROM task_completions WHERE submission_video_id IS NOT NULL"
    )
    op.drop_index(
        "uq_task_student_nonvideo_completion", table_name="task_completions"
    )
    op.drop_index(
        "uq_task_student_video_completion", table_name="task_completions"
    )
    op.drop_column("task_completions", "submission_video_id")
    op.create_unique_constraint(
        "uq_task_student_completion", "task_completions", ["task_id", "student_id"]
    )
    op.drop_constraint("ck_task_resource_type_url", "tasks", type_="check")
    op.execute(
        "ALTER TABLE tasks ALTER COLUMN resource_type TYPE text "
        "USING resource_type::text"
    )
    op.execute(
        "UPDATE tasks SET resource_type = NULL, resource_url = NULL "
        "WHERE resource_type = 'playlist'"
    )
    op.execute(
        "CREATE TYPE task_resource_type_old AS ENUM ('video', 'learning_source')"
    )
    op.execute(
        "ALTER TABLE tasks ALTER COLUMN resource_type TYPE task_resource_type_old "
        "USING resource_type::task_resource_type_old"
    )
    op.execute("DROP TYPE task_resource_type")
    op.execute(
        "ALTER TYPE task_resource_type_old RENAME TO task_resource_type"
    )
    op.create_check_constraint(
        "ck_task_resource_type_url",
        "tasks",
        "(resource_type IS NULL AND resource_url IS NULL) OR "
        "(resource_type IS NOT NULL AND resource_url IS NOT NULL)",
    )
