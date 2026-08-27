# Use the Web UI

English | [中文](index.zh.md)

Start the Web UI through the [root README](../../../README.md#run); the command prints its URL. This guide begins after that server is running. The `dsh` process uses its invoking directory as the default filesystem location, but a fresh Web UI has no selected workspace until you add one.

## Configure a model

Open **Settings → Models**, enter a [DeepSeek API key](https://platform.deepseek.com/), and save it. The model route becomes usable immediately without restarting the server.

The [model configuration guide](./providers.md) covers other providers and custom OpenAI-compatible endpoints.

<a id="discover-and-install-plugins"></a>

## Discover and install plugins

Open **Settings → Plugins → Marketplace**. dsh refreshes the GitHub-backed catalog once in the Host background at startup and keeps a bounded local cache, so a temporary network failure can fall back to the last usable snapshot.

Use text search, categories, or the stars, recent-heat, and latest-update sort modes to browse. You can also describe a goal in the requirement field; matching is bilingual, deterministic, and local, so typing or submitting a requirement makes no LLM or network request.

Select **Install**, review the repository, exact npm version or GitHub commit, install source, and Host privilege warning, then confirm. Installation is serialized and validated; a timeout or failure restores the previous Profile state.

Browsing, search, matching, and installation do not require a GitHub account. If you click a star control without a configured GitHub credential, dsh offers a connection dialog. Cancelling changes nothing; after a successful connection, dsh resumes the pending star action.

## Choose a workspace

Click **Choose workspace**, add the project directory where you started `dsh`, and select it. The session composer remains unavailable until a workspace is selected.

## Run a task

Start a session and send:

> Summarize this repository and identify its main packages.

The agent can read and edit workspace files, run commands, delegate work, and maintain a plan. The Web UI asks before operations that require approval under the active permission policy.

## Continue

- [Configure models](./providers.md)
- [Use the Python SDK](./python-sdk.md)
- [Use other CLI modes](../../../apps/cli/README.md)
- [Develop a plugin](../develop/basic/index.md)
