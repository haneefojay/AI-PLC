# Browser check on an isolated simulated site

The F9 live test uses the short motor plant and normally closed emergency stop from the B9
integration tests. It runs real compilation, verification, approval, deployment and stop.
It does not establish physical acceptance. Keep the [bench checklist](../evaluation/rig-bench-checklist.md)
for the physical rig.

## Prepare the test installation

Use a disposable installation with its own fresh PostgreSQL database, Redis database,
Mailpit and OpenPLC data volume. Never point this test at a working site. Disconnect all
serial hardware. Use a single machine with a browser on loopback and no forwarding proxy.
Do not reuse an installation that already has a target. The test creates a new organisation
and the site can register only one target.

From the repository root after dependency setup, create the fixture files in a new directory.

```sh
export AIPLC_F9_LAB="$(mktemp -d)"
export AIPLC_PLANTS_DIR="$AIPLC_F9_LAB/plants"
uv run python - <<'PY'
import json, os
from pathlib import Path
import yaml
from apps.api.tests.modules.deployments.conftest import rig_profile
from apps.api.tests.modules.deployments.integration.test_real_rig import PROGRAM
from apps.api.tests.modules.runs.conftest import write_short_plant

lab = Path(os.environ["AIPLC_F9_LAB"])
write_short_plant(lab / "plants")
path = lab / "plants/motor-start-stop/plant.yaml"
plant = yaml.safe_load(path.read_text())
next(p for p in plant["io"] if p["tag"] == "ESTOP")["active"] = "low"
path.write_text(yaml.safe_dump(plant))
(lab / "profile.json").write_text(json.dumps(rig_profile(plant)))
(lab / "motor.st").write_text(PROGRAM)
PY
```

Use the same environment for the processes below. Set the test database and Redis URLs,
then set the site settings from [deploy.v1 §8](../specs/deploy-protocol.md#8-site-settings).
Use fresh local secrets for the runtime password and site web secret. Keep the default
loopback approval addresses. Keep the web secret on the server.

```sh
export AIPLC_SITE_ID=f9-simulation
export AIPLC_SITE_BOARD_LINK=tcp:host.docker.internal:5020
export AIPLC_API_ORIGIN=http://127.0.0.1:8011
export AIPLC_API_URL="$AIPLC_API_ORIGIN"
export AIPLC_WEB_BASE_URL=http://localhost:3110
export AIPLC_TRUSTED_ORIGINS='["http://localhost:3110"]'
export PORT=3110 E2E_PORT=3110
make migrate plc-certs compiler-image sandbox-image
docker compose -f compose.rig.yaml up -d --wait
pnpm build
```

Use the pinned runtime image for the run sandbox as well. On rootless Docker where the
serial placeholder fails to mount, add a local Compose override containing
`services: {rig-runtime: {devices: !reset []}}` for **TCP simulation only**. If the container
cannot reach the board via the host alias, use the address of the test host reachable from
that container in the board link. On slow Docker storage set `AIPLC_COMPILE_TIMEOUT_SECONDS=60`
for the test workers.

## Run the test

Start each command in its own shell with the test settings above. Bind the simulated board
only on an isolated test network. Wait for the workers and web server to report readiness.

```sh
uv run aiplc-sim --bind-host 0.0.0.0 board --profile "$AIPLC_F9_LAB/profile.json"
uv run uvicorn aiplc_api.main:app --host 127.0.0.1 --port 8011
uv run python -m aiplc_worker
make run-worker
make site-worker
make site-web
```

Check the API's `/ready` response and run the following with Chromium installed.
The existing site web server must be up on port 3110. The standard web server cannot approve.

```sh
E2E_SKIP_BUILD=1 pnpm --filter @aiplc/web exec playwright test deploy.live.spec.ts --workers=1
```

Check for one passing test and the stopped deployment with its approval and stop events.
If the test is interrupted, stop the simulation and check the runtime before shutting down
the disposable installation. The test needs a fresh site on the next run.
