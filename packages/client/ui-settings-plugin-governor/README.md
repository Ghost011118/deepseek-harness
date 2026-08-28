# @deepseek-ai/dsh-client-ui-settings-plugin-governor

English | [中文](README.zh.md)

Independent **Plugin management** (`manage`) contribution for the Web Plugins settings section. It depends only on `remote.pluginGovernor`, registers after the list and marketplace tabs at order 20, and remains usable when the inventory and marketplace Client package is absent.

The tab reads current Profile admission policy lazily, edits enablement, white-list membership, and conflict priority, then stages the whole policy for supervised restart. It also shows the latest completed trial and can stage restoration of the last working policy. It never installs marketplace packages or changes the live Loader tree.

Registration uses `ctx.slots.inject()`, so the tab follows late section declaration, locale changes, redeclaration, and teardown without owning the Plugins section.

## Model Experience

None, as this browser settings package registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Supervisor required** — saving only stages a Profile policy; restart, health observation, confirmation, and rollback require a configured supervisor.
- **No marketplace dependency** — plugin discovery and installation belong to `dsh-client-ui-settings-plugin-inventory` and remain separately installable.
