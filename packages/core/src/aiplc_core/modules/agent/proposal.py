"""Generate outside the transaction, publish only to the originating draft."""

import uuid
from typing import Any, Protocol

from sqlalchemy import select

from aiplc_agent.engine import Proposal
from aiplc_agent.tools.propose_plant import propose_plant
from aiplc_core.kernel.jobs import JobSpec, TaskiqJobQueue
from aiplc_core.modules.plants import ProjectPlant
from aiplc_core.modules.runs import AgentStopError
from aiplc_simulator.composer import PlantComposer, catalogue

from .bench import bench
from .config import conversation
from .models import Conversation, Snapshot
from .service import AgentService

JOB = "plant.propose"


class ProposalContext(Protocol):
    @property
    def agent(self) -> AgentService: ...


async def generate_plant(payload: dict[str, Any], context: ProposalContext) -> None:
    agent = context.agent
    project = uuid.UUID(payload["project"])
    factory = agent.kernel.session_factory
    async with factory() as db, db.begin():
        row = await ProjectPlant.latest(db, project, lock=True)
        if not row or row.id.hex != payload["id"] or row.status != "proposing":
            return
        snap = await db.get(Snapshot, row.spec_version_id)
        conversation_id = await db.scalar(
            select(Conversation.id).where(Conversation.project_id == project)
        )
        if not snap or not conversation_id:
            row.status = "failed"
            row.revision += 1
            return
        row.status = "generating"
        spec, org, plant_id = snap.spec, snap.organization_id, row.plant_id
    document = None
    try:
        answer = await agent.call(
            org,
            uuid.UUID(payload["user"]),
            propose_plant(spec, catalogue()),
            conversation(agent.kernel.settings),
            conversation=conversation_id,
        )
        proposal = Proposal.model_validate_json(answer.text)
        document = PlantComposer.compose(bench(spec), plant_id, proposal.components).document
    except (ValueError, AgentStopError):
        # Do not send raw provider errors or model output to the project.
        document = None
    async with factory() as db, db.begin():
        row = await ProjectPlant.latest(db, project, lock=True)
        if row and row.id.hex == payload["id"] and row.status == "generating":
            row.document = document
            row.status = "draft" if document else "failed"
            row.revision += 1


def register_proposals(queue: TaskiqJobQueue) -> None:
    queue.register(JobSpec(name=JOB, timeout_seconds=1000, max_attempts=1), generate_plant)
