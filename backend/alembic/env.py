import sys
from pathlib import Path

from alembic import context

# Keep CLI invocations working from the repository root and paths with spaces.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import DatabaseSettings
from app.db import database_engine
from app.models import Base

target_metadata = Base.metadata


def run_migrations():
    url = DatabaseSettings().database_url
    if context.is_offline_mode():
        context.configure(url=url, target_metadata=target_metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return

    supplied = context.config.attributes.get("connection")
    if supplied is not None:
        migrate_connection(supplied)
        return

    engine = database_engine(url)
    try:
        with engine.connect() as connection:
            migrate_connection(connection)
    finally:
        engine.dispose()


def migrate_connection(connection):
    context.configure(connection=connection, target_metadata=target_metadata)
    with context.begin_transaction():
        context.run_migrations()


run_migrations()
