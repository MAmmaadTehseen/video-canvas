# Sculta 建模适配器声明

[`sculta.mjs`](sculta.mjs) 默认导出只读的 `geometry.v1` 声明，使用 `example.sculta` 标识，版本为 `1.0.1`。集成方可离线读取适配器名称、运行器版本及允许的预设。

本版仅补充插件声明作者 [quchenchen](https://github.com/quchenchen/)，运行器版本保持不变。署名仅供展示，不代表运行器归属、身份认证或授权。署名与几何声明按 SDK v0.1.0 核对。声明包不包含运行器，不能据此推断宿主已接入或通过安全评估。

- 适配器为 `sculta.cli.v1`，匹配的运行器版本为 `0.4.6`。
- 预设包括 `room`、`doorway`、`stairs`、`arch`、`podium`、`counter`、`bench`、`shelf`。
- 自定义标志描述适配器支持的能力。宿主仍需校验请求、授权、执行环境和资源限制。本目录不附带 CLI 或可执行命令。

缺少匹配的宿主适配器或运行器时，该能力不可用。仅引入此文件不会注册或启用插件。此处没有提供可安装的归档。

从仓库根目录执行 `node --test plugins/workbench/sculta.test.mjs` 可核对声明内容和只读约束，无需网络、账号或第三方包。
