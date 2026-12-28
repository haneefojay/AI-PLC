# Local operations

Use synthetic tenants and scripted models. A daily PostgreSQL custom dump must
restore into an empty disposable database, pass integrity checks and produce a
success timestamp. Keep seven verified local generations. Never restore into
the source. Preserve audit and verification history pending production review.

Local monitoring collects aggregate outcomes, queue and sandbox health, request
duration, errors, costs and backup age. Keep customer content and identifiers
out of labels and error reports. Exercise alarms without external delivery.

Use the short motor scenario for five queued runs then ten with two workers.
Require exactly one terminal outcome per run, complete drain and no leftover
containers. Exercise quotas, cancellation, worker loss and concurrent staff reads.
Record timings and memory separately from hosted capacity estimates.
