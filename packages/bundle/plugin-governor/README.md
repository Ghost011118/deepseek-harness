# @deepseek-ai/dsh-plugin-governor

English | [中文](README.zh.md)

Independently installable Web Profile bundle for plugin admission management. It mounts `dsh-host-plugin-governor` and `dsh-client-ui-settings-plugin-governor`; it does not mount inventory or marketplace discovery.

## Installation

Install only admission management:

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-governor
```

It can be installed in the same command as `@deepseek-ai/dsh-plugin-marketplace`; their Cordis rows, Remote namespaces, and dependency closures are independent. When developing from a monorepo checkout with `link:`, link this bundle and its matching Host and Client packages as well.

## Model Experience

None, as this bundle only composes browser and Host plugins that register nothing model-facing.

#### KV Cache effect

None; the bundle does not assemble model input.

## Known Limitations and Deferred Work

- This bundle targets the Web Profile and requires its Settings and base Remote services; it is not a headless plugin.
- Policy changes are staged and require a supervised restart; live hot-unloading is intentionally not supported.
- Trial confirmation and automatic rollback require a compatible local supervisor. This bundle does not discover or install marketplace plugins.
