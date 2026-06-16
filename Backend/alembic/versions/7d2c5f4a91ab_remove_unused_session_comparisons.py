"""remove_unused_session_comparisons

Revision ID: 7d2c5f4a91ab
Revises: e8a1f2c3d4b5
Create Date: 2026-04-30 10:30:00.000000

"""

from typing import Sequence, Union

from alembic import op


# revision identifiers, used by Alembic.
revision: str = "7d2c5f4a91ab"
down_revision: Union[str, Sequence[str], None] = "e8a1f2c3d4b5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_table("session_comparisons")

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("DROP TYPE IF EXISTS pacestatus")
        op.execute("DROP TYPE IF EXISTS distancestatus")
        op.execute("DROP TYPE IF EXISTS effortstatus")


def downgrade() -> None:
    """Downgrade schema."""
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("CREATE TYPE pacestatus AS ENUM ('TOO_FAST', 'ON_TARGET', 'TOO_SLOW')")
        op.execute("CREATE TYPE distancestatus AS ENUM ('SHORT', 'ON_TARGET', 'LONG')")
        op.execute("CREATE TYPE effortstatus AS ENUM ('TOO_HIGH', 'ON_TARGET', 'TOO_LOW')")

    op.execute(
        """
        CREATE TABLE session_comparisons (
            id INTEGER NOT NULL,
            weekly_evaluation_id INTEGER NOT NULL,
            session_id INTEGER NOT NULL,
            activity_id INTEGER NOT NULL,
            pace_status pacestatus,
            distance_status distancestatus,
            effort_status effortstatus,
            compliance_score FLOAT,
            fatigue_flag BOOLEAN,
            summary VARCHAR,
            PRIMARY KEY (id),
            FOREIGN KEY(activity_id) REFERENCES activities (id),
            FOREIGN KEY(session_id) REFERENCES training_sessions (id),
            FOREIGN KEY(weekly_evaluation_id) REFERENCES weekly_evaluations (id)
        )
        """
    )
