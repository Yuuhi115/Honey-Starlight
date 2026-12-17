"""Comments, moderation and personal tier boards."""

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('comments',
        sa.Column('target_type', sa.Enum('track', 'album', name='comment_target', native_enum=False, create_constraint=True), nullable=False),
        sa.Column('target_id', sa.Uuid(), nullable=False),
        sa.Column('parent_id', sa.Uuid(), nullable=True),
        sa.Column('reply_to_nickname', sa.String(length=64), nullable=True),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('length(content) BETWEEN 1 AND 500', name='comment_length'),
        sa.ForeignKeyConstraint(['parent_id'], ['comments.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_comments_parent_id'), 'comments', ['parent_id'], unique=False)
    op.create_index(op.f('ix_comments_target_id'), 'comments', ['target_id'], unique=False)
    op.create_index('ix_comments_thread', 'comments', ['target_type', 'target_id', 'parent_id', 'created_at'], unique=False)
    op.create_index(op.f('ix_comments_user_id'), 'comments', ['user_id'], unique=False)

    op.create_table('user_tier_configs',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('tier_count', sa.SmallInteger(), server_default='5', nullable=False),
        sa.Column('tiers_json', sa.JSON(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('tier_count BETWEEN 3 AND 10', name='tier_count_range'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('user_id')
    )

    op.create_table('comment_likes',
        sa.Column('comment_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['comment_id'], ['comments.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('comment_id', 'user_id')
    )

    op.create_table('comment_reports',
        sa.Column('comment_id', sa.Uuid(), nullable=True),
        sa.Column('reporter_id', sa.Uuid(), nullable=False),
        sa.Column('reason', sa.String(length=200), nullable=False),
        sa.Column('status', sa.Enum('pending', 'resolved', 'dismissed', name='report_status', native_enum=False, create_constraint=True), server_default='pending', nullable=False),
        sa.Column('resolved_by', sa.Uuid(), nullable=True),
        sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('length(reason) BETWEEN 1 AND 200', name='report_length'),
        sa.ForeignKeyConstraint(['comment_id'], ['comments.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['reporter_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['resolved_by'], ['users.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_comment_reports_comment_id'), 'comment_reports', ['comment_id'], unique=False)
    op.create_index('ix_reports_queue', 'comment_reports', ['status', 'created_at'], unique=False)
    op.create_index('uq_reports_pending', 'comment_reports', ['comment_id', 'reporter_id'], unique=True,
                    sqlite_where=sa.text("status = 'pending'"),
                    postgresql_where=sa.text("status = 'pending'"))

    op.create_table('user_tier_entries',
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('track_id', sa.Uuid(), nullable=False),
        sa.Column('tier_index', sa.SmallInteger(), nullable=False),
        sa.Column('position', sa.Integer(), server_default='0', nullable=False),
        sa.Column('raw_score', sa.SmallInteger(), nullable=False),
        sa.Column('normalized_score', sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.CheckConstraint('raw_score BETWEEN 1 AND 10 AND normalized_score BETWEEN 1 AND 10', name='tier_scores'),
        sa.CheckConstraint('tier_index BETWEEN 0 AND 9 AND position >= 0', name='tier_position'),
        sa.ForeignKeyConstraint(['track_id'], ['tracks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('user_id', 'track_id', name='uq_tier_user_track')
    )
    op.create_index(op.f('ix_user_tier_entries_track_id'), 'user_tier_entries', ['track_id'], unique=False)


def downgrade() -> None:
    op.drop_table('user_tier_entries')
    op.drop_table('comment_reports')
    op.drop_table('comment_likes')
    op.drop_table('user_tier_configs')
    op.drop_table('comments')
