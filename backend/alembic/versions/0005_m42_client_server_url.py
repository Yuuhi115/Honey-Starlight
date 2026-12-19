"""Add the optional server URL for client bootstrap."""

from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "client_theme_config",
        sa.Column("client_server_url", sa.String(length=255), nullable=True),
    )


def downgrade() -> None:
    # Like 0003, use native DROP COLUMN (SQLite 3.35+). Rebuilding the table
    # misparses the adjacent inline Hero CHECK constraints added by 0003.
    with op.batch_alter_table("client_theme_config", recreate="never") as batch:
        batch.drop_column("client_server_url")
