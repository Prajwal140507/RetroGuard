"""Add optional relay_demo_status and relay_demo_remaining_seconds to sensor_readings

Revision ID: 7c3b8e9a41d2
Revises: 2a9c4e7f1b03
Create Date: 2026-12-14 12:20:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "7c3b8e9a41d2"
down_revision = "2a9c4e7f1b03"
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table("sensor_readings", schema=None) as batch_op:
        batch_op.add_column(sa.Column("relay_demo_status", sa.String(length=16), nullable=True))
        batch_op.add_column(sa.Column("relay_demo_remaining_seconds", sa.Integer(), nullable=True))


def downgrade():
    with op.batch_alter_table("sensor_readings", schema=None) as batch_op:
        batch_op.drop_column("relay_demo_remaining_seconds")
        batch_op.drop_column("relay_demo_status")
