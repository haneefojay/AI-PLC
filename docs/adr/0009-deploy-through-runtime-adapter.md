# ADR-0009: Deploy through the runtime adapter with on-site approval; defer the remote bridge

- **Status:** Accepted
- **Date:** 2026-12-17
- **Deciders:** Ojutalayo Haneef Abiola

## Context

The original plan included a Go "local bridge" that receives signed deploy packages from the
cloud and uploads them to an on-site runtime. For the reference rig, the runtime runs on the
same laptop as the development stack, so the bridge adds a language and a service without
changing what is demonstrated.

## Decision

Deployment goes through the same OpenPLC adapter used for verification, pointed at the
on-site runtime instead of a sandbox. A deployment requires a verified run, an explicit
approval by a person at the rig (in the web app, on the machine connected to the rig), and
writes an audit record (who, what program and version, when, result).

The deploy interface is designed so a remote bridge can be added later without changing
callers. The bridge returns as a product feature for users deploying to their own
controllers over the internet; its language is decided then.

## Consequences

- One less language and service to build and defend now.
- Remote deployment for users is a later milestone, not part of the final-year scope.
