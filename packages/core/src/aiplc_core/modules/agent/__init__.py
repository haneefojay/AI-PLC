"""Agent module: the specification conversation, program generation and repair (agent.v1). This
file is its public interface (ADR-0017 rule 2).
"""

from . import account as account
from . import models as models
from .api import router as router
from .bench import bench as _bench
from .config import AgentConfig as AgentConfig
from .config import provider_key as provider_key
from .proposal import register_proposals as register_proposals
from .service import AgentHistory as AgentHistory
from .service import AgentService as AgentService
from .service import RoundRecord as RoundRecord
from .service import StAnswer as StAnswer
from .service import TaskScript as TaskScript

specification_bench = _bench
