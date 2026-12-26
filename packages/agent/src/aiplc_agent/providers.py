"""One bounded SDK request per reservation. No implicit SDK retries."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, cast

from .engine import TOOLS, Inputs, SubmitInput

LADDER_TOOL = "render_ladder"
ST_TOOL = "submit_program"
DESCRIPTIONS = {
    "propose_plant": "Propose only the components, connections and bindings of a plant.",
    LADDER_TOOL: "Submit the complete ladder program. It is validated, compiled to Structured"
    " Text and tested on the bench. Call it once, with every variable and rung of the program.",
    ST_TOOL: "Submit the complete Structured Text program. It is compiled and tested on the bench."
    " Call it once, with the whole program.",
}
SCHEMAS: dict[str, type[Inputs]] = {**TOOLS, ST_TOOL: SubmitInput}


@dataclass(frozen=True)
class Request:
    """One question to a model. ``tool`` is the one tool the answer must call, if any."""

    system: str
    content: str
    tool: str | None = None


@dataclass(frozen=True)
class Completion:
    """An answer and what it cost.

    ``unusable`` says why an answer cannot be used: it was cut off, refused, or not exactly one
    complete tool call. ``text`` is then empty, and the tokens were still spent.
    """

    text: str
    inputs: int
    outputs: int
    unusable: str | None = None


def definitions(provider: str, names: tuple[str, ...] = tuple(TOOLS)) -> list[dict[str, Any]]:
    """The tools as the provider declares them.

    Rungs nest, so the schema is recursive, and the providers' strict modes do not take recursive
    schemas. The ladder validator checks every answer instead.
    """
    found: list[dict[str, Any]] = []
    for name in names:
        about = {"name": name, "description": DESCRIPTIONS.get(name, name)}
        schema = SCHEMAS[name].model_json_schema()
        if provider == "anthropic":
            found.append({**about, "input_schema": schema})
        else:
            found.append({"type": "function", "function": {**about, "parameters": schema}})
    return found


def request_bytes(request: Request) -> int:
    """An upper bound of the input tokens: no token is shorter than a byte."""
    tools = json.dumps(definitions("openai", (request.tool,))) if request.tool else ""
    return len((request.system + request.content + tools).encode())


async def complete(
    provider: str, key: str, model: str, request: Request, limit: int, timeout_seconds: float = 300
) -> Completion:
    """Stream into a bounded buffer. Only complete answers leave the adapter."""
    if provider == "anthropic":
        return await _anthropic(key, model, request, limit, timeout_seconds)
    if provider == "openai":
        return await _openai(key, model, request, limit, timeout_seconds)
    raise ValueError("Unknown provider")


async def _anthropic(
    key: str, model: str, request: Request, limit: int, timeout_seconds: float
) -> Completion:
    from anthropic import AsyncAnthropic

    writing = request.tool
    # Current models refuse a forced tool call, so the prompt asks for it and the answer is
    # checked. Their thinking counts as output: `limit` must leave room for it.
    tools = {
        "tools": definitions("anthropic", (writing,) if writing else ()),
        "tool_choice": {"type": "auto", "disable_parallel_tool_use": True},
    }
    async with (
        AsyncAnthropic(api_key=key, max_retries=0, timeout=timeout_seconds) as client,
        client.messages.stream(
            model=model,
            system=request.system,
            **cast(Any, tools if writing else {}),
            max_tokens=limit,
            messages=[{"role": "user", "content": request.content}],
        ) as stream,
    ):
        message = await stream.get_final_message()
    text, unusable = "", None
    if message.stop_reason != ("tool_use" if writing else "end_turn"):
        unusable = str(message.stop_reason)
    elif writing:
        calls = [b for b in message.content if b.type == "tool_use"]
        if len(calls) == 1 and calls[0].name == writing:
            text = json.dumps(calls[0].input)
        else:
            unusable = "tool_calls"
    else:
        text = "".join(b.text for b in message.content if b.type == "text")
    return Completion(text, message.usage.input_tokens, message.usage.output_tokens, unusable)


async def _openai(
    key: str, model: str, request: Request, limit: int, timeout_seconds: float
) -> Completion:
    from openai import AsyncOpenAI

    writing = request.tool
    tools = {
        "tools": definitions("openai", (writing,) if writing else ()),
        "tool_choice": {"type": "function", "function": {"name": writing}},
        "parallel_tool_calls": False,
    }
    parts: list[str] = []
    names: list[str] = []
    usage = None
    finish: str | None = None
    several = False
    async with AsyncOpenAI(api_key=key, max_retries=0, timeout=timeout_seconds) as sdk:
        chunks = await sdk.chat.completions.create(
            model=model,
            max_completion_tokens=limit,
            messages=[
                {"role": "system", "content": request.system},
                {"role": "user", "content": request.content},
            ],
            stream=True,
            stream_options={"include_usage": True},
            **cast(Any, tools if writing else {"response_format": {"type": "json_object"}}),
        )
        async for chunk in chunks:
            if chunk.choices:
                choice = chunk.choices[0]
                finish = choice.finish_reason or finish
                if writing:
                    for call in choice.delta.tool_calls or []:
                        several = several or call.index != 0
                        if call.function:
                            names.append(call.function.name or "")
                            parts.append(call.function.arguments or "")
                else:
                    parts.append(choice.delta.content or "")
            if chunk.usage:
                usage = chunk.usage
    if usage is None:
        raise ValueError("Provider did not report usage")
    unusable = None
    # A forced call ends with "stop", a free one with "tool_calls".
    if finish not in ("stop", "tool_calls"):
        unusable = str(finish)
    elif writing and (several or "".join(names) != writing):
        unusable = "tool_calls"
    text = "" if unusable else "".join(parts)
    return Completion(text, usage.prompt_tokens, usage.completion_tokens, unusable)
