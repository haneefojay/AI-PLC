# ADR-0006: Write our own agent loop over the providers' SDKs instead of an agent framework

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The agent drafts a spec, generates logic and runs a compile, simulate and repair loop with
tools. The system must switch between Anthropic and OpenAI models by configuration, and the
key evaluation compares models and "loop versus no loop" fairly. The loop is the project's
main contribution and must be explainable line by line.

## Options considered

1. **General frameworks (LangChain, LangGraph).** Many integrations and graph tooling, but
   heavy abstraction, frequent API churn and harder debugging; their main features (open-ended
   graphs, integrations) are not needed.
2. **Vendor agent SDKs (OpenAI Agents SDK, Claude Agent SDK).** Good loops, but each is built
   around its own vendor's models; running each model in its own vendor's harness would mix
   harness differences into the model comparison.
3. **Thin provider-agnostic library (for example Pydantic AI).** Reasonable middle ground.
4. **Own loop over the official SDKs.** A few hundred lines: provider adapters, tool registry,
   loop controller and run log.

## Decision

Option 4. Components in `packages/agent`:

- **Provider adapters** for the Anthropic and OpenAI SDKs behind one interface with a common
  message and tool-call format.
- **Tool registry**: each tool is a Python function with a Pydantic input model, converted to
  each provider's tool format.
- **Loop controller**: the stages (spec, generate, compile, verify, repair) are fixed in code;
  the model works inside a stage and cannot skip verification.
- **Run log**: every prompt, tool call, result, token count and cost is stored and streamed.

## Consequences

- Identical harness for every model, so benchmark comparisons are fair.
- Retries, streaming and tracing are ours to write and test.
- Option 3 remains a fallback if the adapter layer grows beyond its purpose.
