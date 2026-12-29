"""Add the singleton SMTP configuration, disabled until explicitly enabled."""

from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    smtp = op.create_table(
        "smtp_config",
        sa.Column("id", sa.Integer(), server_default="1", primary_key=True, autoincrement=False),
        sa.Column("enabled", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("host", sa.String(255), server_default="smtp.163.com", nullable=False),
        sa.Column("port", sa.Integer(), server_default="465", nullable=False),
        sa.Column("security", sa.String(16), server_default="ssl", nullable=False),
        sa.Column("username", sa.String(254), nullable=True),
        sa.Column("password_encrypted", sa.Text(), nullable=True),
        sa.Column("from_name", sa.String(120), server_default="Honey & Starlight", nullable=False),
        sa.Column("from_email", sa.String(254), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("id = 1", name="smtp_singleton"),
        sa.CheckConstraint("port BETWEEN 1 AND 65535", name="smtp_port"),
        sa.CheckConstraint("security IN ('ssl', 'starttls', 'none')", name="smtp_security"),
    )
    op.bulk_insert(smtp, [{"id": 1}])


def downgrade() -> None:
    op.drop_table("smtp_config")
