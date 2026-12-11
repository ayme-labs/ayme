---
status: accepted
supersedes: ADR-0025
---

# Application code drives ayme through the runtime object setup returns

ADR-0025 made the runtime session the public browser interface and kept
an internal entry for ayme's own packages. It recorded the session's names and
options, which have since changed. This decision keeps what future work
must respect and leaves names and signatures to the package README.

This decision supersedes ADR-0025.

## Decision

The runtime object that application setup creates, with or without a
framework integration, is the one public interface application code uses
in the browser. Framework integrations are thin adapters over it and add
no operations of their own.

Every registered tool can be reached through that object by name, whether
or not WebMCP publication is on. A programmatic call runs the registered
tool through the same execution path as an agent's call and a Goal Loop
step, so there is one action implementation. It fails by throwing ayme's
errors; only publication turns errors into tool results. It acts as a
Caller of its own.

The internal entry is transitional. It holds what has no public interface yet,
and ayme's own packages move off it as public interfaces appear.

## Considered options

- One typed method per tool: discoverable, but it misses Page Object Tools
  and grows with the tool set.
- Returning tool-failure results to application code: it makes
  applications handle an MCP result shape.
- Sharing the agent's Caller: the Runs log would show an application's
  call as the agent's.

## Consequences

The interface's names and signatures live in the package README.
