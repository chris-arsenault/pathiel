# 0004 — Run authored widgets in a sandbox

- Status: Accepted
- Date: 2026-12-13

## Context

Authors need reusable interactive demonstrations inside lessons. A widget can contain executable code, while the surrounding application has access to a signed-in learner's work.

## Decision

Compile widget source on the server against a versioned SDK. Store a successful build with its content revision. Render the build in a sandboxed iframe with a restricted content security policy and a message bridge to the host.

## Alternatives considered

- **A fixed set of application components** limits executable content but requires an application release for each new interaction.
- **Executing authored modules in the page** makes ordinary React composition easy but shares the application's execution context with authored code.

## Consequences

Authors can reuse one widget with different lesson inputs. The compiler, SDK declarations and browser runtime need coordinated updates. Compilation checks a subset of source behavior, so authors also need a rendered preview and a meaningful fallback.
