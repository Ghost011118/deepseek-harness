# @deepseek-ai/dsh-host-plugin-governor

English | [中文](README.zh.md)

Independent Host Remote for Profile plugin-admission policy. `PluginGovernorGateway` registers `pluginGovernor` with `snapshot`, `save`, `history`, and `restore`; it does not expose inventory or marketplace operations.

`snapshot` reads current non-group Loader entries and the persisted Profile policy. `save` validates referenced ids, priority values, white-list conflicts, and exclusive groups before staging the complete policy. It never changes the live Loader tree. Every save reports `restartRequired: true`, allowing an external supervisor to restart, observe health, confirm the candidate, or restore the previous policy. `history` returns validated completed trials, and `restore` stages the last successfully applied policy.

The public payload types live under `./types`; Typert generates the Host and Client Remote artifacts exposed by `./typert` and `./remote`. Marketplace deployments may omit this package, and governance deployments may omit `dsh-host-plugin-inventory`.

## Model Experience

None, as this Host-only Profile governance Remote registers no prompt, tool, message, or provider request.

#### KV Cache effect

None; this package never assembles model input.

## Known Limitations and Deferred Work

- **Restart supervision is external** — the package stages policy and exposes trial records; it does not own process restart or health observation.
- **Current Profile only** — policy references Loader entry ids from the active Profile and does not manage another Profile or mutate live Fibers.
