# ADR-0021: Deploy from a site instance, approve with a one-time code, and let the I/O board fail safe by itself

- **Status:** Accepted (2026-12-23)
- **Date:** 2026-12-23
- **Deciders:** Ojutalayo Haneef Abiola
- **Related:** [ADR-0004](0004-plants-as-modbus-slaves.md), [ADR-0009](0009-deploy-through-runtime-adapter.md),
  [ADR-0011](0011-hardwired-emergency-stop-on-reference-rig.md), [ADR-0018](0018-platform-administration.md)
- **Evidence:** [spike B9](../spikes/b9-site-link.md) · **Specified in:** [`deploy.v1`](../specs/deploy-protocol.md)

## Context

ADR-0009 decided that a verified program reaches a real controller through the runtime adapter, after a person at the
rig approves it. It left open what "at the rig" means, how the approver proves who they are, and what the I/O board does
when the PLC goes silent. The spike added facts about OpenPLC Runtime v4.4.1:

- **It starts its last program by itself** when it boots, also a program that was stopped before the restart.
- After a crash or a lost link the board hears nothing, and keeps whatever it was last told.
- When a lost link returns, the PLC first repeats its **old** output commands and reads the inputs afterwards.

## Decision

### 1. The site

- A **site** is one API instance and one site worker on the machine that is connected to the rig, marked with
  `AIPLC_SITE_ID`. Only that instance registers a target and approves a deployment, and only for requests that come
  from the machine itself (loopback by default, `AIPLC_SITE_APPROVAL_ADDRESSES`). The site's web server vouches for the
  address with a shared secret, because the proxy of Next.js passes a forged address on.
- A site has **one target**, and a target runs one deployment at a time.
- The runtime's address, its password and the board's port are **site settings**, not part of the target profile.
  A user who could type an address could point our server at any machine on its network.
- The API never talks to the runtime. The site worker does. It reads what to do from the database, not from the job queue: a
  stop must not wait behind a deployment or be lost.

### 2. Approval

- **Owners and administrators** of the organisation register targets and approve. The role is read at the moment of
  approval. Any member requests, and any member stops. The requester may approve their own request; the screen, the
  record and the audit event then say so.
- An approval needs a **TOTP code entered within the last 10 minutes**. A recovery code is accepted in its place, once,
  and the audit event says which was used. A password is not enough. This closes ASVS 6.3.3 for this action only; TOTP
  stays optional elsewhere.
- An approval covers **one program version, one passed run and one version of the target profile**, and names the program
  it replaces. If any of these changes, a new request or a new approval is needed.
- Platform staff never register a target, request, approve or stop.
- Stopping needs no code, password or confirmation. A safety action must not wait for a login problem.

### 3. Stopping stays stopped

After a stop, the site worker loads an empty program into the runtime. It has no I/O and it is not started. A restart of
the runtime then starts nothing that can move the rig.

### 4. The board fails safe by itself

We write our own small Modbus RTU firmware. Upstream's firmware for the Mega has no such behaviour, and the simulated
board must run the same logic to be worth testing.

- Every output is off at power-up and reset, before its pin becomes an output.
- After 500 ms without a valid output command, the board switches every output off and **latches**.
- While latched, every input reads 0. The E-stop is normally closed, so the program sees it as pressed and resets.
- It leaves the latch only after the PLC has read those zeros for 500 ms **and** then commanded every actuator off.
  A lost link can therefore never let a cycle continue: START must be pressed.
- Pin, polarity and pull-up are set for each point, with no default. A blank pin stops the build and the firmware.
- The same C++ core is compiled for the Mega and for the simulated board.

This is a second layer. The first is the hardwired emergency stop (ADR-0011).

### 5. Licences

Deploying to the reference rig follows option 1 of the
[third-party register](../architecture/third-party.md): the runtime is unmodified, its source is the pinned upstream tag,
and the program's source belongs to the person who deploys it and can be exported. Deploying to customers' controllers
needs a new decision.

## Consequences

- A deployment works with no internet, including the TOTP code. It depends on the machine's clock, so the site check
  and the demo checklist compare it with the phone's.
- The runtime starts a **running** deployment again after a power cut. The program begins idle, because it keeps no state.
- A one-off serial error costs nothing. A link that is silent for more than half a second ends the cycle.
- Opening the Mega's USB port resets the board on most Megas. The runtime opens the port again after each failed poll.
  The serial test measures whether the rig needs the reset line disabled.
- **Candidate: an organisation setting that requires a different person to approve.** Requester and approver are stored
  separately, so it needs no change to the data.
- We would know this was wrong if the board latches during normal work, or if members avoid the stop because it is slow.
