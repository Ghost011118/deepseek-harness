# @deepseek-ai/dsh-host-plugin-governor

[English](README.md) | 中文

独立的 Profile 插件准入策略 Host Remote。`PluginGovernorGateway` 以 `pluginGovernor` 命名空间提供 `snapshot`、`save`、`history` 和 `restore`，不包含插件列表或市场操作。

`snapshot` 读取当前非分组 Loader 条目和持久化的 Profile 策略。`save` 在暂存完整策略前校验引用标识、优先级、白名单冲突和互斥组，且不会改变正在运行的 Loader 树。每次保存都返回 `restartRequired: true`，外部守护器可据此重启、观察健康状态、确认候选策略或恢复上一版。`history` 返回经过校验的已完成试运行，`restore` 暂存上一次成功应用的策略。

公共载荷类型由 `./types` 提供；Typert 生成 `./typert` 和 `./remote` 暴露的 Host 与 Client Remote 产物。市场部署可以不安装本包，管理部署也可以不安装 `dsh-host-plugin-inventory`。

## 模型体验

无，因为这个仅限 Host 的 Profile 管理 Remote 不注册提示词、工具、消息或模型请求。

#### KV 缓存影响

无；本包不会组装模型输入。

## 已知限制与延期工作

- **重启监督由外部负责** —— 本包暂存策略并公开试运行记录，不负责进程重启或健康观察。
- **仅限当前 Profile** —— 策略引用活动 Profile 的 Loader 条目标识，不管理其他 Profile，也不改变正在运行的 Fiber。
