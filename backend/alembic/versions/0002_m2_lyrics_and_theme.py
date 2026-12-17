"""Add M2 lyrics and client theme tables."""

from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "track_lyrics",
        sa.Column("track_id", sa.Uuid(), sa.ForeignKey("tracks.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("offset_ms", sa.Integer(), server_default="0", nullable=False),
        sa.Column("source", sa.String(32), nullable=False),
        sa.Column("lines_json", sa.JSON(), nullable=False),
        sa.Column("has_translation", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("has_romaji", sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("source IN ('lrclib', 'youtube_sub', 'netease', 'manual')", name="lyrics_source"),
        sa.CheckConstraint("offset_ms BETWEEN -60000 AND 60000", name="lyrics_offset"),
    )
    theme = op.create_table(
        "client_theme_config",
        sa.Column("id", sa.Integer(), server_default="1", primary_key=True, autoincrement=False),
        sa.Column("app_name", sa.String(120), server_default="Honey & Starlight", nullable=False),
        sa.Column("hero_title", sa.String(200), server_default="Midnight Singing Stream", nullable=False),
        sa.Column("hero_subtitle", sa.String(300), server_default="在深夜星光与蜂蜜旋律里慢慢听歌", nullable=False),
        sa.Column("hero_image_path", sa.String(500), nullable=True),
        sa.Column("backdrop_image_dark_path", sa.String(500), nullable=True),
        sa.Column("backdrop_image_light_path", sa.String(500), nullable=True),
        sa.Column("backdrop_blur_px", sa.Integer(), server_default="18", nullable=False),
        sa.Column("backdrop_opacity", sa.Float(), server_default="0.35", nullable=False),
        sa.Column("accent_honey_dark", sa.String(16), server_default="#F5B041", nullable=False),
        sa.Column("accent_honey_light", sa.String(16), server_default="#D48817", nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("id = 1", name="theme_singleton"),
        sa.CheckConstraint("backdrop_blur_px BETWEEN 0 AND 40", name="theme_blur"),
        sa.CheckConstraint("backdrop_opacity BETWEEN 0 AND 0.9", name="theme_opacity"),
    )
    op.bulk_insert(theme, [{"id": 1}])


def downgrade() -> None:
    op.drop_table("client_theme_config")
    op.drop_table("track_lyrics")
