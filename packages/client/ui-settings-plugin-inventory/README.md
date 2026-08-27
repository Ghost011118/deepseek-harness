# @deepseek-ai/dsh-client-ui-settings-plugin-inventory

English | [中文](README.zh.md)

Web Settings contributions for the Plugins section: the read-only **Plugin list** tab (`all`) and the **Plugin management** tab (`manage`). The Plugins section owns the navigation entry and tab chrome. Plugin activation performs no Remote read. Selecting a tab for the first time mounts it and lazily calls the corresponding `ctx.remote.pluginInventory` method through [`api-remotes`](../../api/remotes/README.md).

The list tab renders a searchable two-column catalog of compact disclosure cards. Each collapsed card uses the short module name as its title and a small effective-enablement tag; enabled entries also show a colored root-fiber status dot. Expanding one card reveals its Loader-tree entry id without a redundant field label, followed by the effective configuration and, for enabled entries, Cordis status. Disabled entries omit the redundant unmounted runtime state. The entry id remains the React key, disclosure identity, detail value, and an additional search target; it is never classified by string shape. The management tab reads the Profile admission policy, lets the operator toggle individual current entries, and keeps comma-separated exclusive groups under an advanced disclosure. **Trial and apply** stages the policy; its latest completed supervised trial is shown, and **Restore previous version** stages the policy preceding the latest successful trial. The page never changes the live Loader tree. Loading and generic failure states stay local to the mounted component. The registration uses `ctx.slots.inject()`, so it follows late tab declaration, redeclaration, locale changes, and teardown without importing the section owner.

## Model Experience

None, as this package only visualizes a Host-owned deployment snapshot in browser Settings and registers nothing model-facing.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **One snapshot per Settings mount or retry** — the tab does not subscribe to Loader changes or automatically refetch after reconnect; switching tabs preserves the current snapshot, while reopening Settings obtains a new one.
- **No live Loader operation** — management stages Profile admission rules only. Restart, health checking, confirmation, and rollback require a separately configured supervisor; it does not provide source provenance, browser-side activation diagnosis, source grouping, or direct runtime plugin mutation.
