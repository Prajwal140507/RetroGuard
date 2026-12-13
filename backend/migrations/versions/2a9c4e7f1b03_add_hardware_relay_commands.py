"""Add hardware relay command table for dry-run and future confirmed control

Revision ID: 2a9c4e7f1b03
Revises: 01ffb3f0fd38
Create Date: 2026-12-14 02:58:00.000000

"""
from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "2a9c4e7f1b03"
down_revision = "01ffb3f0fd38"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "hardware_relay_commands",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("command_id", sa.String(length=64), nullable=False),
        sa.Column("client_request_id", sa.String(length=64), nullable=True),
        sa.Column("device_id", sa.String(length=64), nullable=False),
        sa.Column("requested_state", sa.String(length=16), nullable=False),
        sa.Column("command_mode", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("physical_actuation", sa.Boolean(), nullable=False),
        sa.Column("physical_confirmed_state", sa.String(length=16), nullable=False),
        sa.Column("requested_by", sa.String(length=64), nullable=False),
        sa.Column("ack_note", sa.String(length=255), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["device_id"], ["devices.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    with op.batch_alter_table("hardware_relay_commands", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_client_request_id"), ["client_request_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_command_id"), ["command_id"], unique=True)
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_device_id"), ["device_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_expires_at"), ["expires_at"], unique=False)
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_issued_at"), ["issued_at"], unique=False)
        batch_op.create_index(batch_op.f("ix_hardware_relay_commands_status"), ["status"], unique=False)
        batch_op.create_index("ix_hw_relay_cmd_device_issued", ["device_id", "issued_at"], unique=False)


def downgrade():
    with op.batch_alter_table("hardware_relay_commands", schema=None) as batch_op:
        batch_op.drop_index("ix_hw_relay_cmd_device_issued")
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_status"))
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_issued_at"))
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_expires_at"))
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_device_id"))
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_command_id"))
        batch_op.drop_index(batch_op.f("ix_hardware_relay_commands_client_request_id"))

    op.drop_table("hardware_relay_commands")
