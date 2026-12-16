"""Initial M1 schema."""

from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'albums',
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('release_date', sa.Date(), nullable=True),
        sa.Column('release_type',
            sa.Enum(
                'album', 'ep', 'single', 'cover', 'live', 'stream_cut',
                name='album_release_type', native_enum=False, create_constraint=True,
            ),
            server_default='album', nullable=False,
        ),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('cover_thumb_path', sa.String(length=255), nullable=True),
        sa.Column('cover_full_path', sa.String(length=255), nullable=True),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_table(
        'users',
        sa.Column('email', sa.String(length=254), nullable=False),
        sa.Column('password_hash', sa.String(length=255), nullable=False),
        sa.Column('nickname', sa.String(length=100), nullable=False),
        sa.Column('role',
            sa.Enum(
                'user', 'admin',
                name='user_role', native_enum=False, create_constraint=True,
            ),
            server_default='user', nullable=False,
        ),
        sa.Column('status',
            sa.Enum(
                'active', 'banned',
                name='user_status', native_enum=False, create_constraint=True,
            ),
            server_default='active', nullable=False,
        ),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email')
    )
    op.create_table(
        'invite_codes',
        sa.Column('code', sa.String(length=64), nullable=False),
        sa.Column('max_uses', sa.Integer(), nullable=False),
        sa.Column('used_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('expires_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('is_active', sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.Column('note', sa.Text(), nullable=True),
        sa.Column('created_by', sa.Uuid(), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('max_uses > 0 AND used_count >= 0 AND used_count <= max_uses', name='invite_uses'),
        sa.ForeignKeyConstraint(['created_by'], ['users.id']),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('code')
    )
    op.create_table(
        'playlists',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_playlists_user_id'), 'playlists', ['user_id'], unique=False)
    op.create_table(
        'tracks',
        sa.Column('title', sa.String(length=255), nullable=False),
        sa.Column('artist', sa.String(length=255), server_default='HACHI', nullable=False),
        sa.Column('album_id', sa.Uuid(), nullable=True),
        sa.Column('release_date', sa.Date(), nullable=True),
        sa.Column('release_type',
            sa.Enum(
                'album', 'ep', 'single', 'cover', 'live', 'stream_cut',
                name='track_release_type', native_enum=False, create_constraint=True,
            ),
            server_default='single', nullable=False,
        ),
        sa.Column('category',
            sa.Enum(
                'original', 'cover', 'live', 'collab',
                name='track_category', native_enum=False, create_constraint=True,
            ),
            server_default='original', nullable=False,
        ),
        sa.Column('vocal',
            sa.Enum(
                'solo', 'duet', 'chorus',
                name='track_vocal', native_enum=False, create_constraint=True,
            ),
            server_default='solo', nullable=False,
        ),
        sa.Column('original_artist', sa.String(length=255), nullable=True),
        sa.Column('duration_sec', sa.Integer(), nullable=True),
        sa.Column('disc_no', sa.Integer(), server_default='1', nullable=False),
        sa.Column('track_no', sa.Integer(), nullable=True),
        sa.Column('audio_path', sa.String(length=255), nullable=True),
        sa.Column('audio_mime', sa.String(length=64), nullable=True),
        sa.Column('audio_size_bytes', sa.BigInteger(), nullable=True),
        sa.Column('audio_sha256', sa.String(length=64), nullable=True),
        sa.Column('has_lyrics', sa.Boolean(), server_default=sa.false(), nullable=False),
        sa.Column('status',
            sa.Enum(
                'draft', 'published',
                name='track_status', native_enum=False, create_constraint=True,
            ),
            server_default='draft', nullable=False,
        ),
        sa.Column('source_url', sa.Text(), nullable=True),
        sa.Column('notes', sa.Text(), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('cover_thumb_path', sa.String(length=255), nullable=True),
        sa.Column('cover_full_path', sa.String(length=255), nullable=True),
        sa.ForeignKeyConstraint(['album_id'], ['albums.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_tracks_album_id'), 'tracks', ['album_id'], unique=False)
    op.create_index('ix_tracks_status_created_at', 'tracks', ['status', 'created_at'], unique=False)
    op.create_index('ix_tracks_status_original_artist', 'tracks', ['status', 'original_artist'], unique=False)
    op.create_table(
        'favorites',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('track_id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['track_id'], ['tracks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id', 'track_id')
    )
    op.create_index(op.f('ix_favorites_track_id'), 'favorites', ['track_id'], unique=False)
    op.create_table(
        'play_history',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('track_id', sa.Uuid(), nullable=False),
        sa.Column('played_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(['track_id'], ['tracks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_play_history_track_id'), 'play_history', ['track_id'], unique=False)
    op.create_index('ix_play_history_user_track_time', 'play_history', ['user_id', 'track_id', 'played_at'], unique=False)
    op.create_table(
        'playlist_tracks',
        sa.Column('playlist_id', sa.Uuid(), nullable=False),
        sa.Column('track_id', sa.Uuid(), nullable=False),
        sa.Column('position', sa.Integer(), nullable=False),
        sa.Column('added_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['playlist_id'], ['playlists.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['track_id'], ['tracks.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('playlist_id', 'track_id')
    )
    op.create_index('ix_playlist_tracks_playlist_position', 'playlist_tracks', ['playlist_id', 'position'], unique=False)
    op.create_index(op.f('ix_playlist_tracks_track_id'), 'playlist_tracks', ['track_id'], unique=False)
    op.create_table(
        'track_aliases',
        sa.Column('track_id', sa.Uuid(), nullable=False),
        sa.Column('alias', sa.String(length=255), nullable=False),
        sa.Column('lang',
            sa.Enum(
                'ja', 'romaji', 'zh',
                name='alias_language', native_enum=False, create_constraint=True,
            ),
            nullable=False,
        ),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(['track_id'], ['tracks.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_track_aliases_track_id'), 'track_aliases', ['track_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_track_aliases_track_id'), table_name='track_aliases')
    op.drop_table('track_aliases')
    op.drop_index(op.f('ix_playlist_tracks_track_id'), table_name='playlist_tracks')
    op.drop_index('ix_playlist_tracks_playlist_position', table_name='playlist_tracks')
    op.drop_table('playlist_tracks')
    op.drop_index('ix_play_history_user_track_time', table_name='play_history')
    op.drop_index(op.f('ix_play_history_track_id'), table_name='play_history')
    op.drop_table('play_history')
    op.drop_index(op.f('ix_favorites_track_id'), table_name='favorites')
    op.drop_table('favorites')
    op.drop_index('ix_tracks_status_original_artist', table_name='tracks')
    op.drop_index('ix_tracks_status_created_at', table_name='tracks')
    op.drop_index(op.f('ix_tracks_album_id'), table_name='tracks')
    op.drop_table('tracks')
    op.drop_index(op.f('ix_playlists_user_id'), table_name='playlists')
    op.drop_table('playlists')
    op.drop_table('invite_codes')
    op.drop_table('users')
    op.drop_table('albums')
