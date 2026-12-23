"""Allow AI BYOK as a lyrics source on all tracks."""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

OLD_SOURCE_CHECK = "source IN ('lrclib', 'youtube_sub', 'netease', 'manual')"
NEW_SOURCE_CHECK = "source IN ('lrclib', 'youtube_sub', 'netease', 'manual', 'ai_byok')"


def _replace_source_check(condition: str) -> None:
    if op.get_context().dialect.name == "sqlite":
        with op.batch_alter_table("track_lyrics") as batch:
            batch.drop_constraint("lyrics_source", type_="check")
            batch.create_check_constraint("lyrics_source", condition)
    else:
        op.drop_constraint("lyrics_source", "track_lyrics", type_="check")
        op.create_check_constraint("lyrics_source", "track_lyrics", condition)


def upgrade() -> None:
    _replace_source_check(NEW_SOURCE_CHECK)


def downgrade() -> None:
    # Preserve the lyrics and timestamps when reverting to the older source vocabulary.
    op.execute("UPDATE track_lyrics SET source = 'manual' WHERE source = 'ai_byok'")
    _replace_source_check(OLD_SOURCE_CHECK)
