"""Add Hero overlay settings to the existing client theme."""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "client_theme_config",
        sa.Column(
            "hero_overlay_color", sa.String(16),
            sa.CheckConstraint("hero_overlay_color IN ('dark', 'cream')", name="theme_hero_overlay_color"),
            nullable=False, server_default="dark",
        ),
    )
    op.add_column(
        "client_theme_config",
        sa.Column(
            "hero_overlay_opacity", sa.Float(),
            sa.CheckConstraint("hero_overlay_opacity BETWEEN 0 AND 0.9", name="theme_hero_overlay_opacity"),
            nullable=False, server_default="0.45",
        ),
    )


def downgrade() -> None:
    op.drop_column("client_theme_config", "hero_overlay_opacity")
    op.drop_column("client_theme_config", "hero_overlay_color")
