# @deepseek-ai/dsh-host-plugin-inventory

[English](README.md) | 中文

当前 Cordis Loader 树及其 Profile 所有的准入策略的 Host 投影。`PluginInventoryGateway` 注册 `pluginInventory` 服务，并发布由 Typert 生成的直接 Remote：`pluginInventory/list`、`pluginInventory/governor`、`pluginInventory/saveGovernor`、`pluginInventory/governorHistory` 和 `pluginInventory/restoreGovernor`。每次清单调用都直接读取 `ctx.loader.entries()`，跳过结构性的 group 行，再按 Loader 顺序返回其余条目，并且只包含 Loader 条目 id、模块标识、有效启用状态与当前根 Fiber 阶段。

阶段为 `pending`、`loading`、`active`、`failed` 或 `unloading`；条目没有存活的根 Fiber 时则为 `null`。该快照刻意只表示调用当下：Loader 仍是唯一的生命周期权威，本包不拥有缓存、历史、来源模型、事件流或修改路径。公开 payload 类型位于 `./types`，Typert 生成由 `./typert` 与 `./remote` 导出的 Host 和 Client Remote 产物。

`governor` 返回当前 Profile 策略及其可引用的条目 id；`saveGovernor` 校验全部 id，拒绝格式错误的数组与只有一个成员的互斥组，然后把完整策略暂存为可恢复事务。它绝不修改正在运行的 Loader 树：每次保存都返回 `restartRequired: true`，外部守护器可以重启并健康检查候选，随后确认或回滚。`governorHistory` 只返回已校验的已完成试运行元数据；`restoreGovernor` 会暂存最近一次成功试运行之前的策略。

该服务仅供 Remote 使用，刻意不声明同进程 Cordis `Context` merge。Client 包通过显式的 [`api-remotes`](../../api/remotes/README.zh.md) 组合消费它，而不导入 Host 实现。

## 模型体验

无，因为这个仅限 Host 的清单投影不注册提示词、工具、消息或提供方请求。

#### KV Cache 影响

无；本包从不组装模型输入。

## 已知限制与暂缓事项

- **Loader 状态仅表示调用当下** —— 结果不包含 Loader 事件订阅；只要不存在存活的根 Fiber，就会报告 `null`，而不区分其原因。试运行历史只包含已配置守护器写入的终态结果。
- **不修改运行中的 Loader** —— 服务不会启用、停用、添加、移除、启动、停止或重载插件；它只为后续受控重启持久化 Profile 准入规则。
