# @deepseek-ai/dsh-plugin-marketplace

[English](README.md) | 中文

可独立安装到 Web Profile 的插件列表与市场 bundle。它挂载 `dsh-host-plugin-inventory` 和 `dsh-client-ui-settings-plugin-inventory`，不挂载 Profile 准入管理。

## 安装

只安装插件列表与市场：

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-marketplace
```

安全地同时安装两个独立能力：

```sh
dsh plugin --profile web add @deepseek-ai/dsh-plugin-marketplace @deepseek-ai/dsh-plugin-governor
```

从 monorepo 检出中使用 `link:` 开发时，需要同时链接本 bundle 及匹配的 Host、Client 包；包管理器的链接不会自动物化被链接包的依赖。正式发布包安装时会正常解析这些依赖。

## 模型体验

无，因为本 bundle 只装配不注册模型可见内容的浏览器与 Host 插件。

#### KV 缓存影响

无；本 bundle 不组装模型输入。

## 已知限制与后续工作

- 本 bundle 面向 Web Profile，依赖其中的设置页、连接和基础 Remote 服务；它不是无界面插件。
- 市场刷新、安装和 GitHub 点星需要网络。连接 GitHub 始终可选，只会在用户主动点星时请求。
- Profile 安装通过重启生效。本地进程守护器必须在 Profile `package.json.lock` 存在期间推迟包指纹重启，确保安装响应能够返回。
