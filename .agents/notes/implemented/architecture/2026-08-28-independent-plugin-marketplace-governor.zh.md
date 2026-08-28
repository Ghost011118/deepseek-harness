# Agent Note: 独立的插件市场与插件管理包

Status: implemented

[English](2026-08-28-independent-plugin-marketplace-governor.md) | 中文

## 问题

插件发现与 Profile 准入管理具有不同的依赖、故障模式和部署需求。共用一个 Host Remote 和一个 Client 包会使旧浏览器产物或不完整部署调用当前 Host 不提供的方法，也导致任一能力无法单独安装。

## 决策

插件列表与市场操作保留在 `dsh-host-plugin-inventory` 和 `dsh-client-ui-settings-plugin-inventory` 的 `pluginInventory` 命名空间。Profile 准入策略迁移到 `dsh-host-plugin-governor` 和 `dsh-client-ui-settings-plugin-governor` 的 `pluginGovernor` 命名空间。

每个 Client 包独立注册设置标签，并且只依赖匹配的 Remote。插件列表包注册 `all` 与 `marketplace`，管理包注册 `manage`。基础 Web bundle 不再预先插入任一能力；Web Profile 通过自己的 `dsh.profile.bundles` 列表启用任一独立 bundle，因此同时安装两者时，每项能力都只会出现一组 Host/Client。

## 考虑过的替代方案

**保留单包并按条件隐藏标签。** 这仍会让一个产物承担两套不兼容依赖，且无法阻止旧 Client 代码调用缺失的 Host 方法。

**只拆 Client，继续共用 Host Remote。** 这会让管理能力继续依赖列表安装，也无法形成可独立发布的 Host 包。

## 后果

每项能力的部署都必须包含匹配的 Host 与 Client 包。每个 Client 包只挂载自己的生成 Remote contribution；共享 API Remote 装配不包含任一可选命名空间。生成的 Typert 产物、包清单、测试和文档分别覆盖每个独立包以及组合后的三标签设置页面。
