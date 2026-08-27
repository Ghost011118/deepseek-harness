# @deepseek-ai/dsh-host-plugin-inventory

English | [中文](README.zh.md)

Host projection of the current Cordis Loader tree and its Profile-owned admission policy. `PluginInventoryGateway` registers the `pluginInventory` service and publishes generated direct Remotes: `pluginInventory/list`, `pluginInventory/governor`, `pluginInventory/saveGovernor`, `pluginInventory/governorHistory`, and `pluginInventory/restoreGovernor`. Every inventory call reads `ctx.loader.entries()` directly, skips structural group rows, and returns the remaining entries in Loader order with only their Loader entry id, module specifier, effective enablement, and current root Fiber phase.

The phase is `pending`, `loading`, `active`, `failed`, or `unloading`; it is `null` when the entry has no live root Fiber. The snapshot is intentionally point-in-time: Loader remains the sole lifecycle authority, while this package owns no cache, history, provenance model, event stream, or mutation path. Its public payload types live under `./types`, and Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`.

`governor` exposes the current Profile policy and the entry ids it may reference. `saveGovernor` validates every id, rejects malformed arrays and one-member exclusive groups, then stages the complete policy as a recoverable transaction. It never mutates the live Loader tree: every save reports `restartRequired: true`, so an external supervisor may restart, health-check, and either confirm or roll back the candidate. `governorHistory` exposes only validated completed trial metadata; `restoreGovernor` stages the policy before the last successful trial.

The service is Remote-only and deliberately declares no same-process Cordis `Context` merge. Client packages consume it through the explicit [`api-remotes`](../../api/remotes/README.md) assembly rather than importing the Host implementation.

## Model Experience

None, as this Host-only inventory projection registers no prompt, tool, message, or provider request.

#### KV Cache effect

None; this package never assembles model input.

## Known Limitations and Deferred Work

- **Point-in-time Loader state only** — the result contains no Loader event subscription; a missing root Fiber is reported as `null`, regardless of why no live root exists. Trial history is limited to terminal results written by the configured supervisor.
- **No live Loader mutation** — the service does not enable, disable, add, remove, start, stop, or reload plugins. It only persists Profile admission rules for a supervised restart.
