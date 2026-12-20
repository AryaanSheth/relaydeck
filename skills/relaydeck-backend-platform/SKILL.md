---
name: relaydeck-backend-platform
description: "Use for backend services, Go/Python/TypeScript/Rust, networking, APIs, queues, storage, SQL, CI, Docker, Kubernetes, Terraform, Google Cloud and other infrastructure, production debugging and reliability."
---

# Relaydeck Backend Platform

Read AGENTS.md, project docs and existing test/build tooling first. Check public version-specific APIs with Context7 when useful, never with confidential code or private identifiers.

- For architecture, use codebase-design and domain-modeling when boundaries or interfaces are unclear. Avoid speculative abstractions; prefer a small coherent change.
- For reliability, capture a failing test or reproducible measurement before fixing; use native OMO debugging, tdd or property-based-testing for suitable invariants, and verification-before-completion at the end.
- For backend work, check correctness across timeouts, cancellation, retries, idempotency, concurrency, partial failure, input validation and logging. Benchmark representative workloads and compare before/after rather than guessing.
- Use local repo tools and GitHub native skill for PR/CI evidence. Use installed docker, kubectl, terraform and gcloud when the repo requires them. Check the target context explicitly and use read-only commands and dry runs/plans by default. Do not deploy, apply, destroy, alter production data, rotate secrets, or perform infrastructure mutations without the user's explicit authorization.
- For databases, prefer an isolated local/test instance and transactions or migration dry-runs. Never inspect secrets or dump customer data into chat.
- For changes affecting authentication, trust boundaries, sensitive data or dependency security, load security-best-practices, security-threat-model or differential-review as appropriate.
- Run focused unit/integration tests, build/lint and relevant race or load checks; record what actually ran and any unverified risks.
