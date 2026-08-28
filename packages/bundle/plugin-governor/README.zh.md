# @deepseek-ai/dsh-plugin-governor

[English](README.md) | 中文

可独立安装到 Web Profile 的插件准入管理 bundle。它挂载 `dsh-host-plugin-governor` 和 `dsh-client-ui-settings-plugin-governor`，不挂载插件列表或市场发现。

## 安装

只安装准入管理：

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-governor
```

它可以与 `@deepseek-ai/dsh-plugin-marketplace` 在同一条命令中安装；两者的 Cordis 行、Remote 命名空间与依赖闭包互相独立。从 monorepo 检出中使用 `link:` 开发时，也需要同时链接本 bundle 及匹配的 Host、Client 包。

## 模型体验

无，因为本 bundle 只装配不注册模型可见内容的浏览器与 Host 插件。

#### KV 缓存影响

无；本 bundle 不组装模型输入。

## 已知限制与后续工作

- 本 bundle 面向 Web Profile，依赖其中的设置页和基础 Remote 服务；它不是无界面插件。
- 策略变更会先暂存并通过受控重启生效；有意不支持实时热卸载。
- 试运行确认和自动回滚需要兼容的本地守护器。本 bundle 不负责发现或安装市场插件。
