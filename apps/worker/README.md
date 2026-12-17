# aiplc-worker

Background worker. It runs the jobs registered in `aiplc_core.registry` from the Redis Streams
queue (ADR-0015): account emails from B3, verification runs from B4.

```sh
make worker            # uv run python -m aiplc_worker
```

Settings come from `AIPLC_` environment variables (see `.env.example`): `AIPLC_REDIS_URL`,
`AIPLC_DATABASE_URL`, the SMTP settings, `AIPLC_SECRETS_KEY` (must match the API's) and
`AIPLC_WORKER_PROCESSES`.
