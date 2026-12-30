# 质感调节 · 图片模板

- 电影级光影校正（`cinematic_light_correction`）

直接读取 [manifest.json](manifest.json) 中的 `templates` 数组，按 `id` 取用 `prompt`。本包仅含只读资源，可离线使用，无需宿主或 SDK。此目录未打包为可安装的 ZIP。

在本目录执行 `node --test light.test.mjs` 验证内容。

来源为连镜 [TEMPLATE_PRESETS](https://github.com/zaylora/video-canvas/blob/812bc82a26a06fb639db9a8981f948a80edb479a/web/src/constants/presets.ts#L720)，沿用仓库根目录的 MIT 许可。
