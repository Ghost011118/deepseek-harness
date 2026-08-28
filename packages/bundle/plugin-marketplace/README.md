# @deepseek-ai/dsh-plugin-marketplace

English | [中文](README.zh.md)

Independently installable Web Profile bundle for the plugin list and marketplace. It mounts `dsh-host-plugin-inventory` and `dsh-client-ui-settings-plugin-inventory`; it does not mount Profile admission management.

## Installation

Install only the list and marketplace:

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-marketplace
```

Install both independent capabilities safely:

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-marketplace @deepseek-ai/dsh-plugin-governor
```

When developing from a monorepo checkout with `link:`, link this bundle and its matching Host and Client packages; package-manager links do not materialize the linked package's dependencies. Published installs resolve those dependencies normally.

## Model Experience

None, as this bundle only composes browser and Host plugins that register nothing model-facing.

#### KV Cache effect

None; the bundle does not assemble model input.

## Known Limitations and Deferred Work

- This bundle targets the Web Profile and requires its Settings, connection, and base Remote services; it is not a headless plugin.
- Catalog refresh, installation, and GitHub starring require network access. GitHub connection remains optional and is requested only when the user stars a plugin.
- Profile installation is restart-based. A local process supervisor must defer package-fingerprint restarts while the Profile `package.json.lock` exists so the install response can complete.
