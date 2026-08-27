# 使用 Web UI

[English](index.md) | 中文

请先按照[根目录 README](../../../README.zh.md#run) 中的说明启动 Web UI；命令会打印其访问地址。本指南从服务器已经运行的状态开始。`dsh` 进程会把启动时所在的目录作为默认文件系统位置；全新的 Web UI 则不会选中任何工作区，你需要添加一个工作区。

## 配置模型

打开**设置 → 模型**，输入 [DeepSeek API 密钥](https://platform.deepseek.com/)并保存。模型路由会立即可用，不需要重启服务器。

[模型配置指南](./providers.zh.md)介绍其他提供方和自定义 OpenAI 兼容端点。

<a id="discover-and-install-plugins"></a>

## 发现并安装插件

打开**设置 → 插件 → 插件市场**。dsh 启动时会由 Host 在后台刷新一次 GitHub 目录，并保留有界的本地缓存；网络暂时不可用时，可以回退到最近一次可用快照。

你可以使用文字搜索、功能分类，以及点星数、近期热度和最近更新排序来浏览插件。也可以在需求输入框直接描述目标；匹配采用确定性的中英文本地算法，因此输入或提交需求都不会调用 LLM，也不会产生网络请求。

选择**安装**后，先查看仓库、精确的 npm 版本或 GitHub Commit、安装来源与 Host 权限警告，再确认安装。安装过程会串行执行并接受校验；超时或失败时恢复原有 Profile 状态。

浏览、搜索、需求匹配与安装都不需要 GitHub 账号。若尚未配置 GitHub 凭据便点击点星控件，dsh 才会显示连接对话框；取消不会产生任何变化，连接成功后则继续刚才待处理的点星操作。

## 选择工作区

点击**选择工作区**，添加启动 `dsh` 时所在的项目目录，然后选中它。选中工作区前，会话输入框不可用。

## 运行任务

启动一个会话并发送：

> Summarize this repository and identify its main packages.

Agent（智能体）可以读取和编辑工作区文件、运行命令、委派工作并维护计划。如果根据当前权限策略，某项操作需要审批，Web UI 会先询问你。

## 继续使用

- [配置模型](./providers.zh.md)
- [使用 Python SDK](./python-sdk.zh.md)
- [使用其他 CLI 模式](../../../apps/cli/README.zh.md)
- [开发插件](../develop/basic/index.zh.md)
