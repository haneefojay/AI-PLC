"""One bounded SDK request per reservation. No implicit SDK retries."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, cast

from .engine import PROMPT, TOOLS, Candidate


@dataclass(frozen=True)
class Completion:
    text: str
    inputs: int
    outputs: int


def definitions(provider: str) -> list[dict[str, Any]]:
    return [
        (
            {"name": name, "input_schema": model.model_json_schema()}
            if provider == "anthropic"
            else {
                "type": "function",
                "function": {"name": name, "parameters": model.model_json_schema()},
            }
        )
        for name, model in TOOLS.items()
    ]


async def complete(provider: str, key: str, model: str, content: str, limit: int) -> Completion:
    """Stream into a bounded buffer. Only validated structured responses leave the adapter."""
    generating = content.startswith("{") and json.loads(content)["stage"] in ("generate", "repair")
    schema = Candidate.model_json_schema()
    if provider == "anthropic":
        from anthropic import AsyncAnthropic

        async with (
            AsyncAnthropic(api_key=key, max_retries=0, timeout=60) as client,
            client.messages.stream(
                model=model,
                system=PROMPT,
                **cast(
                    Any,
                    {
                        "tools": [{"name": "compile_program", "input_schema": schema}],
                        "tool_choice": {
                            "type": "tool",
                            "name": "compile_program",
                            "disable_parallel_tool_use": True,
                        },
                    }
                    if generating
                    else {},
                ),
                max_tokens=limit,
                messages=[{"role": "user", "content": content}],
            ) as stream,
        ):
            msg = await stream.get_final_message()
            if generating:
                calls = [b for b in msg.content if b.type == "tool_use"]
                text = (
                    json.dumps(calls[0].input)
                    if len(calls) == 1 and calls[0].name == "compile_program"
                    else ""
                )
            else:
                text = "".join(b.text for b in msg.content if b.type == "text")
            return Completion(
                text,
                msg.usage.input_tokens,
                msg.usage.output_tokens,
            )
    if provider != "openai":
        raise ValueError("Unknown provider")
    from openai import AsyncOpenAI

    async with AsyncOpenAI(api_key=key, max_retries=0, timeout=60) as sdk:
        chunks = await sdk.chat.completions.create(
            model=model,
            max_completion_tokens=limit,
            messages=[{"role": "system", "content": PROMPT}, {"role": "user", "content": content}],
            stream=True,
            stream_options={"include_usage": True},
            **cast(
                Any,
                {
                    "tools": [
                        {
                            "type": "function",
                            "function": {"name": "compile_program", "parameters": schema},
                        }
                    ],
                    "tool_choice": {"type": "function", "function": {"name": "compile_program"}},
                    "parallel_tool_calls": False,
                }
                if generating
                else {"response_format": {"type": "json_object"}},
            ),
        )
        parts: list[str] = []
        usage = None
        names: list[str] = []
        invalid = False
        async for chunk in chunks:
            if chunk.choices:
                delta = chunk.choices[0].delta
                if generating:
                    for call in delta.tool_calls or []:
                        if call.index != 0:
                            invalid = True
                        if call.function:
                            names.append(call.function.name or "")
                            parts.append(call.function.arguments or "")
                else:
                    parts.append(delta.content or "")
            if chunk.usage:
                usage = chunk.usage
        if usage is None:
            raise ValueError("Provider did not report usage")
        if generating and (invalid or "".join(names) != "compile_program"):
            parts = []
        return Completion("".join(parts), usage.prompt_tokens, usage.completion_tokens)
