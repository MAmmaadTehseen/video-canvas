# 取色 · community.palette 1.0.0

用于个人画布单张图片的 V1 自定义面板。需要启用[图片插件协议](../../../../docs/canvas-product-plugin.zh-CN.md)的 0.8.5 宿主。面板无需额外安装 SDK 或运行时组件。本目录只提供源码与本地构建方法，不会自动安装插件。

## 复用配色

1. 选中个人画布中已经保存、上传完成且可编辑的图片，点击「取色」。界面显示原图预览和最多四种推荐颜色。
2. 点击图片中的颜色，将它放在首位。相同色值只保留一次，多于四种时移去末位。「恢复推荐」可回到初始排序。完全透明区域不能作为颜色。
3. 点击色值旁的「复制」可取单色。点击「复制提示词」得到一段可粘贴到下一镜图片或视频提示词的文字，例如 `参考配色：#543e74、#ffac5e、#478e99、#d35852`。沙箱可能限制剪贴板，此时保留选区，使用 Ctrl / ⌘ + C 手动复制。插件不会直接改写提示词或调用模型。
4. 「另存色板」按当前顺序绘制一张 1000 × 260 PNG，附带各色的十六进制值。宿主创建一个新图片节点并连接来源，保留原图。复制无需另存。关闭或在编码时取消，均不会提交新结果。

## 处理边界

- [入口](index.js)使用 `definePluginUI(1, {palette})`，仅接收当前图的 Blob。按浏览器解码方向读第一帧，将采样长边限制在 384 像素、预览长边限制在 1440 像素。随后释放原始位图。解码本身仍可能占用原图大小的瞬时内存，不能据此承诺超大图峰值。
- 各 RGB 通道按高五位分组，以透明度累加权重并求加权平均，按权重降序保留最多四组，同权时按首次扫描顺序排列。全透明区域不参与推荐。手动拾取使用预览对应位置，忽略留白。HEX 代表采样 RGB，未携带透明度。缩放、色彩管理、透明度舍入可能导致色差。
- [清单](manifest.json)只申请 `canvas.image.read`、`canvas.asset.create`、`canvas.node.create`、`canvas.history.commit`。确认后仅提交一次 `{type: "create-node", image, label, linkFromSource: true}`。不携带节点标识、视频字段或替换指令。
- V1 没有换源通知。面板被移除时忽略迟到结果，宿主在提交时复核原图、选中状态、编辑权限与插件版本。宿主拒绝后清空预览与色值，需重新打开。读取错误可重新解码，编码失败可重试保存。宿主接受后的撤销、上传与重试走原有画布流程。

## 离线复验

准备 Bun 1.4.3、Python 3、shasum 和 unzip。测试使用宿主的 Web 依赖和其中的 jsdom，首次检出请在 web 目录按锁文件安装完整依赖（含可选依赖）。从仓库根目录执行以下命令。两次构建均在临时目录中进行，不覆盖已有 ZIP。

```sh
dir=$(mktemp -d)
src=plugins/candidates/community.palette/1.0.0
env -i PATH="$PATH" bash "$src/build.sh" "$dir/palette.zip"
env -i PATH="$PATH" bash "$src/build.sh" "$dir/check.zip"
cmp "$dir/palette.zip" "$dir/check.zip"
env -i PATH="$PATH" HOME="$dir" PALETTE_ZIP="$dir/palette.zip" \
  bun test --no-env-file --no-install --tsconfig-override "$PWD/web/tsconfig.app.json" ./plugins/tests/palette.test.mjs
```

[回归测试](../../../tests/palette.test.mjs)执行本地构建的 ZIP，模拟像素、剪贴板和编码，使用宿主实际回包校验和尺寸检查。测试只用于自己构建并确认过来源的归档。真实照片、半透明边缘、动图第一帧、EXIF 方向、内存峰值、换源与授权失效、上传、撤销重做及重开应在隔离宿主另验。上架前仍需上游审核和安全检查。
