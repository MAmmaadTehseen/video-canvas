# 设定图 · 图片模板

- 角色脸部三视图（`character_face_three_view`）
- 角色三视图（`character_three_view_generation`）
- 角色四视图（`character_four_view_generation`）
- 产品三视图（`product_three_view`）

直接读取 [manifest.json](manifest.json) 中的 `templates` 数组，按 `id` 取用 `prompt`。本包仅含只读资源，可离线使用，无需宿主或 SDK。此目录未打包为可安装的 ZIP。

在本目录执行 `node --test sheets.test.mjs` 验证内容。

来源为连镜 [TEMPLATE_PRESETS](https://github.com/zaylora/video-canvas/blob/812bc82a26a06fb639db9a8981f948a80edb479a/web/src/constants/presets.ts#L720)，沿用仓库根目录的 MIT 许可。
