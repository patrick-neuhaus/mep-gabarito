"""add upload source and tile offsets

Revision ID: 0003
Revises: 0002
Create Date: 2026-07-07
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("datasets", sa.Column("source_png", sa.LargeBinary(), nullable=True))
    op.add_column("tiles", sa.Column("offset_x", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("tiles", sa.Column("offset_y", sa.Integer(), nullable=False, server_default="0"))


def downgrade() -> None:
    op.drop_column("tiles", "offset_y")
    op.drop_column("tiles", "offset_x")
    op.drop_column("datasets", "source_png")
