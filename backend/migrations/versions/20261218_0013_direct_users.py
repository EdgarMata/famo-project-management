"""Support direct accounts and mandatory first-access password changes."""

from alembic import op
import sqlalchemy as sa

revision = "20261218_0013"
down_revision = "20261214_0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("user_account", sa.Column("email", sa.String(254)))
    op.add_column("user_account", sa.Column(
        "must_change_password", sa.Boolean(), nullable=False, server_default=sa.false(),
    ))
    op.add_column("user_account", sa.Column("created_by", sa.Uuid()))
    op.create_foreign_key(
        "fk_user_account_created_by_user_account", "user_account", "user_account",
        ["created_by"], ["id"], ondelete="RESTRICT",
    )
    op.create_unique_constraint("uq_user_account_email", "user_account", ["email"])
    op.execute("""
        UPDATE user_account AS account SET email = invitation.email
        FROM (
            SELECT DISTINCT ON (accepted_user_id) accepted_user_id, email
            FROM user_invitation
            WHERE accepted_user_id IS NOT NULL AND accepted_at IS NOT NULL
            ORDER BY accepted_user_id, accepted_at, id
        ) AS invitation
        WHERE account.id = invitation.accepted_user_id
    """)


def downgrade() -> None:
    op.drop_constraint("fk_user_account_created_by_user_account", "user_account", type_="foreignkey")
    op.drop_constraint("uq_user_account_email", "user_account", type_="unique")
    op.drop_column("user_account", "created_by")
    op.drop_column("user_account", "must_change_password")
    op.drop_column("user_account", "email")
