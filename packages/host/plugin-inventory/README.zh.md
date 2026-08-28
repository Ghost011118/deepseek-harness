# @deepseek-ai/dsh-host-plugin-inventory

[English](README.md) | 中文

当前 Cordis Loader 清单与精选 GitHub 插件市场的 Host 拥有方。`PluginInventoryGateway` 注册 `pluginInventory` 服务，并发布由 Typert 生成的 `list`、`marketplace`、`installMarketplacePlugin`、`viewerStars` 与 `setMarketplaceStar` 直接 Remote。

`list` 直接读取 `ctx.loader.entries()`，跳过结构性的 group 行，再按 Loader 顺序返回其余条目的 id、模块标识、有效启用状态与当前根 Fiber 阶段。阶段为 `pending`、`loading`、`active`、`failed` 或 `unloading`；条目没有存活的根 Fiber 时则为 `null`。

插件市场在启动时执行一次有界的后台刷新；GitHub 不可用时可回退到过期的本地快照。公开发现流程不会解析 GitHub 凭据。安装只允许使用当前目录修订中确定的不可变包目标，并委托给 Profile 插件控制器。只有用户明确执行点星操作后，查看本人点星与修改点星状态才会解析 `GITHUB_TOKEN`。

公开 payload 类型位于 `./types`，Typert 通过 `./typert` 与 `./remote` 导出生成的 Host 和 Client Remote 产物。匹配的清单 Client 直接导入并挂载自己的 `./remote` contribution，使这个可选命名空间不会进入共享 [`api-remotes`](../../api/remotes/README.zh.md) 装配。

## 模型体验

无，因为这个仅限 Host 的清单投影不注册提示词、工具、消息或提供方请求。

#### KV Cache 影响

无；本包从不组装模型输入。

## 已知限制与暂缓事项

- **Loader 状态只表示调用当下** —— `list` 不包含持久的失败历史或订阅；只要不存在存活的根 Fiber，就会报告 `null`，而不区分其原因。
- **精选且有界的目录** —— 发现流程只接受已验证的目录条目与有界 GitHub 响应。刷新失败可以返回过期缓存，但不会把安装范围扩大到浏览器任意提供的仓库。
- **安装依赖重启** —— 安装更新 Profile 并要求重启，不会修改正在运行的 Loader。本地 supervisor 必须在 `package.json.lock` 存在时推迟包指纹重启，使 Remote 响应能够完成。
- **GitHub 连接可选** —— 浏览与安装不需要令牌；只有用户明确点星后，同步本人点星与修改点星状态才需要用户提供的 `GITHUB_TOKEN`。
