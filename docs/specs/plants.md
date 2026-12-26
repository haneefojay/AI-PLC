# Plants contract (`plants.v1`, `trace.v1` over HTTP)

- **Version:** 1 · **Status:** Accepted (2026-12-17) · **Phase:** B2 · **Consumed by:** F2
- **Source of truth for shapes:** `apps/api/openapi.json` (schemas `PlantList`, `PlantSummary`,
  `PlantDetail`, `PlantSpec`, `AppliedSafetyRule`, `Trace`). The definition and the trace mirror
  [`plant-format.md`](plant-format.md) and [`trace-format.md`](trace-format.md) and their JSON
  Schemas field for field.
- **Conventions:** [`api-conventions.md`](api-conventions.md) (paths, request ids, error envelope).

`plants.v1` serves the reference plant catalogue: each plant's definition, the fixed safety rules
applied to it, and the committed trace of its golden program in every scenario. It is read-only.
Plants are versioned files in `plants/` ([`plants/README.md`](../../plants/README.md)), loaded and
checked when the API starts; a plant that fails to load stops start-up rather than disappearing
from the catalogue.

## 1. Endpoints

| Endpoint                                              | Purpose                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| `GET /v1/plants`                                      | Catalogue: id, name, description, version, I/O count, scenarios (`initial`: where one starts when that is not the plant's rest state, added in F7), `rig_time_of` (added in B9) |
| `GET /v1/plants/{plant_id}`                           | Full definition with the fixed safety rules applied           |
| `GET /v1/plants/{plant_id}/reference-trace?scenario=` | The golden program's committed trace for one scenario (`trace.v1`) |

All three are unauthenticated while the API runs locally and require authentication from B3.

## 2. `GET /v1/plants`

```json
{
  "items": [
    {
      "id": "tank-fill-drain",
      "name": "Tank fill and drain",
      "description": "…",
      "version": "sha256:3f…",
      "rig_time_of": null,
      "io_count": 10,
      "scenarios": [{ "id": "normal", "description": "Start, fill, drain, fill again, stop.", "duration_s": 33, "initial": null }]
    }
  ],
  "next_cursor": null
}
```

The response uses the pagination shape of `api-conventions.md` from the start; `next_cursor` is
always `null` because the catalogue fits in one page. Items are ordered by plant id.

`rig_time_of` is null, or the id of the plant that this one repeats with real process times
([`plant-format.md`](plant-format.md) §13). Clients offer such a plant for manual runs only, never for a
specification or an agent run.

## 3. `GET /v1/plants/{plant_id}`

```json
{
  "version": "sha256:3f…",
  "definition": { "version": 1, "id": "tank-fill-drain", "io": ["…"], "components": ["…"], "…": "…" },
  "safety_rules": [
    {
      "id": "SR-ESTOP",
      "text": "Pressing the E-stop switches off every actuator within one scan of the PLC seeing it, …",
      "fixed": true,
      "expressions": [
        { "scenario": "normal", "expression": "after(not ESTOP, within: 150ms) not INLET and not DRAIN" }
      ]
    }
  ]
}
```

| Field          | Meaning                                                                                 |
| -------------- | --------------------------------------------------------------------------------------- |
| `version`      | The definition's content hash ([`plant-format.md`](plant-format.md) §11), also the `ETag` |
| `definition`   | The `plants.v1` definition as validated: I/O map (each point also carries its derived `table` and `iec_location`, output only), components, interlocks, faults, scenarios, assertions, diagram hints, reference programs |
| `safety_rules` | Every fixed rule ([`safety-rules.md`](safety-rules.md)) in the order runs report them, with the expression evaluated in each scenario (the start-up rule's deadline depends on the scenario's first action) |

**Caching.** The response carries `ETag: "<version>"`. A request with a matching `If-None-Match`
gets `304 Not Modified` with no body. Clients may cache definitions by version indefinitely.

**Invariants**

- `fixed` is always `true`. The safety rules are applied in code to every run; nothing in the
  definition, this API or any later endpoint can remove or edit them.
- Field names are those of the plant format (for example an output's `class`), not Python names.

## 4. `GET /v1/plants/{plant_id}/reference-trace?scenario=<id>`

Returns the committed `plants/<id>/reference/<scenario>.trace.json` (`.trace.json.gz` for a plant with
real process times) as a `trace.v1` document
([`trace-format.md`](trace-format.md)). These traces are produced by
`aiplc-sim regen-reference` on the real compiler and runtime, and CI checks that a fresh golden
run is still equivalent to them (`trace-format.md` §5). `scenario` is required.

A trace is a few hundred kilobytes at most, or a few megabytes with real process times (`trace-format.md` §6); clients should cache it by
plant version and scenario.

## 5. Errors

All errors use the envelope of `api-conventions.md`.

| Status | `error.code`       | When                                                                   |
| ------ | ------------------ | ---------------------------------------------------------------------- |
| 404    | `not_found`        | Unknown plant id; unknown scenario; no committed trace for the scenario |
| 422    | `validation_error` | `scenario` missing from the reference-trace request                     |

## 6. Out of scope

Project compositions use [plant-composer.v1](plant-composer.md). Live traces use [runs.v1](runs.md). Plant time
("minutes of plant time", design spec) is not part of `plants.v1`: traces are in wall-clock
seconds. See the faster-than-real-time Candidate in the B2 implementation notes.
