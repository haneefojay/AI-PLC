# Security policy

## Reporting a vulnerability

Please report security issues privately to the maintainer, **@haneefojay** on GitHub. Do not
open a public issue. Include steps to reproduce and the impact you expect. You will get an
acknowledgement within 7 days.

## Scope

Areas of particular concern:

- **Sandbox escape.** AI-generated programs are compiled and executed. Every run executes in
  an isolated, short-lived container with no network access and resource limits. Any way for
  a program to reach the host, the network or another run is critical.
- **Deploy path.** Nothing may reach a physical controller without explicit approval by a
  person on site. Any bypass is critical.
- **Modbus exposure.** Modbus has no authentication. Runtime Modbus ports must never be
  reachable from outside the local machine or plant network.
- **Secrets and tenant data.** Projects and programs belong to their owners. Cross-tenant
  access, leaked API keys or leaked programs are high severity.
- **Cost abuse.** Ways to bypass per-user limits on runs or AI spend.

## Safety of generated programs

Generated programs are drafts that a qualified engineer must review. Verification in
simulation shows that a program behaved correctly in the scenarios and fault cases that were
checked; it is not a proof of correctness and the software is not certified for
safety-critical use (no SIL rating). A program that passes verification but behaves unsafely
is treated as a security issue: please report it as above.

## Supported versions

Only the latest `main` is supported while the project is pre-1.0.
