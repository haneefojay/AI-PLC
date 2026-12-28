from uuid import UUID
from zipfile import ZipFile

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from aiplc_core.kernel.archive import write_rows

from .models import Conversation, Message, Round, Snapshot


async def export(db: AsyncSession, projects: list[UUID], runs: list[UUID], z: ZipFile) -> None:
    await write_rows(
        db,
        z,
        "specifications",
        select(Snapshot.id, Snapshot.project_id, Snapshot.spec, Snapshot.plant_id).where(
            Snapshot.project_id.in_(projects)
        ),
    )
    await write_rows(
        db,
        z,
        "conversations",
        select(
            Conversation.id,
            Conversation.project_id,
            Conversation.draft,
            Conversation.revision,
            Conversation.plant_id,
        ).where(Conversation.project_id.in_(projects)),
    )
    await write_rows(
        db,
        z,
        "messages",
        select(Message.conversation_id, Message.role, Message.text)
        .join(Conversation)
        .where(Conversation.project_id.in_(projects))
        .order_by(Message.id),
    )
    await write_rows(
        db,
        z,
        "rounds",
        select(Round.run_id, Round.number, Round.program_id, Round.explanation, Round.result).where(
            Round.run_id.in_(runs)
        ),
    )
