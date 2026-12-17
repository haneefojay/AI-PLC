# ADR-0012: Choose the AI model by benchmark behind a swappable provider interface

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

Claude and GPT models both lead on agentic coding and change frequently. Choosing by brand
would be arbitrary and hard to defend; locking into one vendor is a product risk.

## Decision

- Provider and model are configuration (`AIPLC_AI_PROVIDER`, `AIPLC_AI_MODEL`); both
  Anthropic and OpenAI adapters are maintained and tested.
- Development starts with one provider. Once the loop works, the benchmark runs the same tasks
  on the leading models from both providers and scores first-attempt compile rate, final pass
  rate after the loop, rounds, cost per task and latency. The default model follows the
  results.
- No fine-tuning: a strong general model with good tools, schemas, examples and safety rules.
- Cheaper models may handle clarifying questions; stronger models generate logic.

## Consequences

- Switching provider is a configuration change, not a code change.
- The benchmark doubles as the evaluation chapter's main result.
