# Replace custom memory wrappers with Eve built-in default memory

- **Date:** 2026-12-06
- **Status:** Accepted
- **Scope:** Agent memory (`agent/memory.ts`, removed `agent/lib/memory/*`, `agent/memory/*`, subagent memory slots)

## Context

The initial Foreman baseline carried custom `brain` and `preferences` memory wrappers (`agent/lib/memory/brain.ts`, `agent/lib/memory/scope.ts`, subagent `memory/brain.ts` mounts, and `factoryBrainPolicy`). Those wrappers duplicated Eve's built-in file memory primitives, remained coupled to a single `FACTORY_REPO`, and added custom approval logic for features unused by the deterministic workflow.

## Decision

Remove all custom memory modules, subagent `brain` mounts, and `factoryBrainPolicy`, and fall back to Eve's standard built-in default memory slot at `agent/memory.ts` using `defineMemory({ provider: fileMemory(), scope: byPrincipal })`.

## Alternatives considered

- Rewriting the custom `brain` provider to be multi-repo scoped per allowlisted repository: rejected as unnecessary complexity when Eve's built-in default memory already satisfies standard per-principal persistence and repositories keep durable guidance in their own `AGENTS.md`.

## Consequences and security impact

- Subagents (`analyst`, `implementer`, `reviewer`, `classifier`, `researcher`) mount no memory slots, keeping each station stateless and isolated to its workflow handoff.
- `byPrincipal` automatically disables memory for anonymous and service/unattended callers.
