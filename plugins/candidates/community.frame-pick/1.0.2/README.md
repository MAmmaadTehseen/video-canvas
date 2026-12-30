# 挑帧

个人画布的视频节点工具，插件版本 `1.0.2`，仅适配 `0.8.5` 的 V2 自定义面板。本次把时间计算收进插件目录，重新构建时使用新版本号。原有操作、权限和输出格式保持不变。

## 从一段视频挑选参考图

1. 在可编辑的个人画布上选中一个已有视频的节点，点击「挑帧」。面板读取当前视频及其元数据，按时长和帧率展示最多 32 张缩略图。
2. 点击缩略图直接选取，或用「开头」「末尾」、滑杆和秒数输入框定位，再点「选取当前画面」。左右键每次微调 1/30 秒，按住 Shift 每次移动 1 秒。步长用于定位，解码画面取决于视频本身。请在末尾核对实际画面。
3. 右侧按选择顺序编号。点击已选时间可回看，移除后可重新选择。每次最多 9 张，两个时刻至少相隔 15 毫秒。
4. 点击「另存为图片」才开始依次提取 PNG。如果同批图片字节完全相同，面板会标出序号。可选「全部保留」「仅存不同画面」或「返回调整」。仅存不同画面时，保留每组第一张，按原选择顺序重新编号。
5. 插件向宿主一次提交整批新图片节点，并请求将它们连回原视频。原视频保留，可在画布上自主选择图片作为下一镜的参考。

## 权限和边界

- 预览和取帧使用 `canvas.video.read`、`canvas.video.metadata`、`canvas.video.thumbnails`、`canvas.video.frame`。插件仅访问当前已授权的视频，不调用模型或外部服务。
- 另存使用 `canvas.asset.create`、`canvas.node.create`、`canvas.history.commit`。提交前取消或失去写入权限会放弃本批。读取失败时可检查视频和授权后重试。
- 单张 PNG 上限 20 MiB。比较时每次从两张图各读取最多 64 KiB，已提取的图片仍需占用内存。内容相近但字节不同的图片会分别保留。
- `timing.js` 的分段中点、暂存和步进规则分别与 `web/src/utils/canvas/trim.ts`、`web/src/utils/canvas/frame.ts` 对照。构建只使用插件目录内的源文件。

## 操作示例

在 4 秒的合成短片中，依次选取 0 秒、1/30 秒和 0.810 秒。前两个时刻得到相同的 PNG，面板先展示重复序号。点击「仅存不同画面」后，提交的两张图分别对应 0 秒与 0.810 秒。

| 打开面板                                         | 核对重复画面                                                 |
| ------------------------------------------------ | ------------------------------------------------------------ |
| ![当前视频及其缩略图，尚未选取](docs/before.png) | ![第 1、2 张相同，可全部保留或仅存不同画面](docs/review.png) |

截图来自离线浏览器运行的本插件。视频使用合成画面，缩略图、取帧与提交接口由测试样例模拟。

## 离线构建与测试

准备 Bash、Bun 1.4.3、Python 3、shasum、unzip 和 cmp。运行测试还需要已安装仓库的 Web 依赖。在仓库根目录使用新的临时目录，构建脚本拒绝覆盖已有 ZIP。

```bash
set -eu
out=$(mktemp -d)
src=plugins/candidates/community.frame-pick/1.0.2
env -i PATH="$PATH" bash "$src/build.sh" "$out/pick.zip"
env -i PATH="$PATH" bash "$src/build.sh" "$out/check.zip"
cmp "$out/pick.zip" "$out/check.zip"
env -i PATH="$PATH" HOME="$out" FRAME_PICK_ZIP="$out/pick.zip" \
  bun test --no-env-file --no-install --tsconfig-override "$PWD/web/tsconfig.app.json" \
  ./plugins/tests/frame-pick.test.mjs
```

测试从 ZIP 加载真实面板代码，使用模拟媒体和宿主的请求、结果校验函数，覆盖时间规则、选取顺序、重复画面复核、取消和只读保护。真实视频解码、来源连线和整批撤销还需在可编辑画布中核对。
