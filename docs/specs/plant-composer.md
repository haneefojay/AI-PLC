# plant-composer.v1

ADR-0008 level 2. An organisation member reviews a proposed plant alongside the exact
confirmed specification. Project access, archive, origin and error rules follow io-spec.v1.
All project paths below start with /v1/projects/{project_id}/plant.

- GET /v1/plant-components returns the component JSON Schema with parameter bounds.
- GET returns revision (initially zero), status (empty, proposing, failed, draft or confirmed),
  spec_version_id, and components (the editable arguments), plus detail (plants.v1 PlantDetail with a v2 definition) when available.
- POST /propose accepts revision and spec_version_id for a confirmed spec without a reference
  plant. Returns 202. Poll GET for completion. A new proposal supersedes the current draft.
  A failed or superseded job cannot overwrite another version.
- PATCH accepts revision and components, the complete list with only parameter changes.
- POST /confirm accepts revision and locks the displayed definition. All writes return the
  current state. Stale changes return 409. Invalid definitions return 422. Inaccessible
  resources return 404. Confirmation is a human action unavailable to the model.

For runs.v1 send mode agent, spec_version_id and the confirmed definition's plant_id
(detail.definition.id, composed- followed by the version UUID in hex). The run snapshots
the plant document and hash. Earlier confirmed versions remain usable with their exact spec.
The report says composed_plant and explains the shared misunderstanding risk. Deployment is
unavailable. Omit plant_id for existing scripted specification checks.

The agent's propose_plant stage takes a confirmed spec and catalogue. Its only output is
a JSON object with components. The server owns all other fields including the fixed checks.
The proposal uses the specification provider and existing call budget.
