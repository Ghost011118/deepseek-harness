# @deepseek-ai/dsh-host-plugin-inventory

English | [中文](README.zh.md)

Host owner of the current Cordis Loader inventory and the curated GitHub-backed plugin marketplace. `PluginInventoryGateway` registers the `pluginInventory` service and publishes generated direct Remotes for `list`, `marketplace`, `installMarketplacePlugin`, `viewerStars`, and `setMarketplaceStar`.

`list` reads `ctx.loader.entries()` directly, skips structural group rows, and returns the remaining entries in Loader order with their id, module specifier, effective enablement, and current root Fiber phase. The phase is `pending`, `loading`, `active`, `failed`, or `unloading`; it is `null` when the entry has no live root Fiber.

Marketplace discovery performs one bounded background refresh at startup and falls back to a stale local snapshot when GitHub is unavailable. Public discovery never resolves a GitHub credential. Installation is restricted to the immutable package target selected from the current catalog revision and is delegated to the Profile plugin controller. Viewer-star reads and star changes resolve `GITHUB_TOKEN` only after an explicit user star action.

Public payload types live under `./types`; Typert exposes the generated Host and Client Remote artifacts through `./typert` and `./remote`. The matching Inventory Client imports its own `./remote` contribution and mounts it directly, keeping this optional namespace out of the shared [`api-remotes`](../../api/remotes/README.md) assembly.

## Model Experience

None, as this Host-only inventory projection registers no prompt, tool, message, or provider request.

#### KV Cache effect

None; this package never assembles model input.

## Known Limitations and Deferred Work

- **Point-in-time Loader state** — `list` contains no durable failure history or subscription; a missing root Fiber is reported as `null`, regardless of why no live root exists.
- **Curated and bounded catalog** — discovery accepts only validated catalog entries and bounded GitHub responses. A failed refresh can return a stale cache, but it never expands installation to an arbitrary browser-supplied repository.
- **Restart-based installation** — installation updates the Profile and requires a restart; it does not mutate the live Loader. A local supervisor must defer package-fingerprint restarts while `package.json.lock` exists so the Remote response can complete.
- **Optional GitHub connection** — browsing and installation do not need a token. Viewer-star synchronization and star changes require a user-supplied `GITHUB_TOKEN` after an explicit star action.
