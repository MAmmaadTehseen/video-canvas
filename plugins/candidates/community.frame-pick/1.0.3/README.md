# 视频挑帧 1.0.3

本版为 `community.frame-pick` 补充包作者署名 [quchenchen](https://github.com/quchenchen/)。署名仅供展示，不证明身份、授权或通过审核。署名按 SDK v0.1.0 的作者字段规则核对。此包继续走原生视频 V2 三文件预检，不能按 V3 包安装或评级。

构建时复用 [1.0.2 的源码、面板和构建器](../1.0.2/README.md)，须保留该目录。新 ZIP 仅更新清单中的版本与作者，原件仍可独立构建。操作说明与截图沿用原版。

清单保留 `hostRange =0.8.5`。安装前须向目标宿主确认它支持 `author` 字段并完成预检。旧宿主或旧 SDK 可能拒绝该字段。新包须独立审核，不能沿用原包的批准记录。

## 离线复验

准备原版说明中的依赖和 Bun 1.4.3，在仓库根目录运行以下 Bash 命令。测试会分别加载新旧 ZIP，核对署名、权限与面板行为。

```bash
set -eu
src=plugins/candidates/community.frame-pick
out=$(mktemp -d)
for v in 1.0.2 1.0.3; do
  env -i PATH="$PATH" bash "$src/$v/build.sh" "$out/$v.zip"
  env -i PATH="$PATH" HOME="$out" FRAME_PICK_ZIP="$out/$v.zip" \
    bun test --no-env-file --no-install --tsconfig-override "$PWD/web/tsconfig.app.json" \
    ./plugins/tests/frame-pick.test.mjs
done
env -i PATH="$PATH" bash "$src/1.0.3/build.sh" "$out/repeat.zip"
cmp "$out/1.0.3.zip" "$out/repeat.zip"
for entry in dist/main.js ui/panel.json; do
  cmp <(unzip -p "$out/1.0.2.zip" "$entry") <(unzip -p "$out/1.0.3.zip" "$entry")
done
```
