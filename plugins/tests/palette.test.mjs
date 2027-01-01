import { test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "../../web/node_modules/jsdom";
import {
  readCustomImageResult,
  prepareCustomImage,
} from "../../web/src/product-plugins/custom-result";

const zip = process.env.PALETTE_ZIP;
const file = (path) => execFileSync("unzip", ["-p", zip, path], { encoding: "utf8" });
const grants = [
  "canvas.image.read",
  "canvas.asset.create",
  "canvas.node.create",
  "canvas.history.commit",
];
const colors = ["#543e74", "#ffac5e", "#478e99", "#d35852"];
const pixels = [
  [84, 62, 116, 255],
  [255, 172, 94, 255],
  [71, 142, 153, 255],
  [211, 88, 82, 255],
  [0, 0, 0, 0],
];
const png = new Blob(["synthetic"], { type: "image/png" });
async function until(check) {
  const end = Date.now() + 2000;
  while (!check()) {
    if (Date.now() > end) throw Error("等待取色面板超时");
    await Bun.sleep(4);
  }
}

test("仅新版增加包作者署名，原版清单和权限保持不变", () => {
  const readManifest = (version) =>
    JSON.parse(
      readFileSync(
        new URL(`../candidates/community.palette/${version}/manifest.json`, import.meta.url),
        "utf8",
      ),
    );
  const original = readManifest("1.0.0");
  expect(original.version).toBe("1.0.0");
  expect(original).not.toHaveProperty("author");
  const updated = readManifest("1.0.1");
  expect(updated).toEqual({
    ...original,
    version: "1.0.1",
    author: { name: "quchenchen", url: "https://github.com/quchenchen/" },
  });
  const manifest = JSON.parse(file("manifest.json"));
  expect(manifest).toEqual(manifest.version === original.version ? original : updated);
});

test("独立 V1 自定义取色面板，四项权限，无写原图或读取其他节点权限", () => {
  expect(
    execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" }).trim().split("\n").sort(),
  ).toEqual(["dist/main.js", "manifest.json", "ui/panel.json"]);
  expect(JSON.parse(file("manifest.json"))).toMatchObject({
    pluginId: "community.palette",
    schemaVersion: 1,
    sdkVersion: 1,
    hostRange: "=0.8.5",
    entry: "dist/main.js",
    ui: "ui/panel.json",
    permissions: grants,
    contributions: [
      {
        surface: "canvas.nodeToolbar",
        actionId: "palette",
        icon: "lightbulb",
        label: "取色",
        panel: "palette",
        nodeTypes: ["image"],
      },
    ],
  });
  expect(JSON.parse(file("ui/panel.json"))).toEqual({
    id: "palette",
    actionId: "palette",
    layout: "custom",
    controls: [],
  });
});

/** 执行本地 ZIP 的注册入口。模拟浏览器像素、剪贴板和 PNG 编码，回包交给宿主实际校验器。 */
function mount({
  rows = pixels,
  bitmap,
  encode,
  write,
  commit,
  locale = "zh-CN",
  width = 5,
  height = 1,
} = {}) {
  const { window } = new JSDOM("<main></main>");
  const { document } = window,
    root = document.querySelector("main");
  const stats = {
    closed: 0,
    decoded: 0,
    freed: 0,
    operations: [],
    encoded: [],
    texts: [],
    copied: [],
    samples: [],
    drawn: [],
  };
  const contexts = new Map();
  window.HTMLCanvasElement.prototype.getContext = function () {
    if (!contexts.has(this))
      contexts.set(this, {
        canvas: this,
        drawImage: (...a) => stats.drawn.push(a.slice(1)),
        clearRect() {},
        fillRect() {},
        fillText: (v) => stats.texts.push(v),
        getImageData: (x, y, w, h) => {
          stats.samples.push([x, y, w, h]);
          return {
            data: new Uint8ClampedArray(w === 1 && h === 1 ? (rows[x] ?? rows[0]) : rows.flat()),
          };
        },
      });
    return contexts.get(this);
  };
  window.HTMLCanvasElement.prototype.toBlob = function (cb, kind) {
    stats.encoded.push([this.width, this.height, kind]);
    if (encode) encode(cb);
    else cb(png);
  };
  let action;
  const decode = async (blob, options) => {
    stats.decoded++;
    expect(blob).toBe(png);
    expect(options.imageOrientation).toBe("from-image");
    if (bitmap) return await bitmap(stats);
    return { width, height, close: () => stats.freed++ };
  };
  const clipboard = {
    writeText: async (s) => {
      if (write) await write(s);
      stats.copied.push(s);
    },
  };
  runInNewContext(
    file("dist/main.js"),
    {
      document,
      window,
      Blob,
      navigator: { clipboard },
      createImageBitmap: decode,
      definePluginUI(version, actions) {
        expect(version).toBe(1);
        expect(action).toBeUndefined();
        expect(Object.keys(actions)).toEqual(["palette"]);
        action = actions.palette;
      },
    },
    { timeout: 2000 },
  );
  expect(stats.decoded).toBe(0);
  const result = action({
    root,
    image: png,
    theme: "light",
    locale,
    close: () => stats.closed++,
    commit: async (payload) => {
      if (commit) await commit(payload);
      stats.operations.push(readCustomImageResult(payload, grants));
    },
  });
  expect(result).toBeUndefined();
  const get = (key) => root.querySelector("#" + key);
  const codes = () => [...root.querySelectorAll("#colors input")].map((el) => el.value);
  const point = (x) => {
    const canvas = get("preview");
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 5, height: 1 });
    canvas.dispatchEvent(new window.MouseEvent("click", { clientX: x, clientY: 0, bubbles: true }));
  };
  return {
    window,
    stats,
    root,
    get,
    codes,
    point,
    ready: () => until(() => !get("save").disabled),
    failed: () => until(() => get("notice").getAttribute("role") === "alert"),
  };
}

test("四色样例按首次出现打破平局，透明区不占位，单色和整组提示词都可复制", async () => {
  const p = mount();
  await p.ready();
  expect(p.codes()).toEqual(colors);
  expect(p.stats.freed).toBe(1);
  expect(p.get("prompt").value).toBe("参考配色：" + colors.join("、"));
  p.get("colors").querySelector("button").click();
  await until(() => p.stats.copied.length === 1);
  p.get("copy").click();
  await until(() => p.stats.copied.length === 2);
  expect(p.stats.copied).toEqual([colors[0], p.get("prompt").value]);
  expect(p.stats.operations).toHaveLength(0);
  p.get("cancel").click();
  expect(p.stats.closed).toBe(1);
});

test("同组 RGB 按不透明度加权，透明像素不计权，最多四种", async () => {
  const p = mount({
    rows: [
      [8, 8, 8, 64],
      [12, 12, 12, 192],
      [100, 0, 0, 255],
      [255, 0, 255, 0],
      [0, 255, 0, 1],
      [24, 40, 32, 2],
      [16, 16, 16, 3],
    ],
  });
  await p.ready();
  expect(p.codes()).toEqual(["#0b0b0b", "#640000", "#101010", "#182820"]);
});

test("点图取色同步色值、提示词与保存顺序，透明处不改色，可恢复初始结果", async () => {
  const p = mount();
  await p.ready();
  p.point(2);
  expect(p.codes()).toEqual([colors[2], colors[0], colors[1], colors[3]]);
  expect(p.get("prompt").value.startsWith("参考配色：" + colors[2])).toBe(true);
  p.point(4);
  expect(p.codes()[0]).toBe(colors[2]);
  p.get("reset").click();
  expect(p.codes()).toEqual(colors);
  p.point(3);
  const order = p.codes();
  p.get("save").click();
  p.get("save").click();
  await until(() => p.stats.operations.length === 1);
  expect(p.stats.texts).toEqual(order);
  expect(p.stats.encoded).toEqual([[1000, 260, "image/png"]]);
  const payload = p.stats.operations[0];
  expect(payload).toEqual({ type: "create-node", label: "色板", image: png, linkFromSource: true });
  for (const permission of grants)
    expect(() =>
      readCustomImageResult(
        payload,
        grants.filter((x) => x !== permission),
      ),
    ).toThrow();
  for (const extra of [{ nodeId: "other" }, { mediaType: "image" }, { type: "replace-node" }])
    expect(() => readCustomImageResult({ ...payload, ...extra }, grants)).toThrow();
});

test("全透明空态不写结果，超大图只按预览与缩略尺寸读取像素并释放原位图", async () => {
  const p = mount({ rows: [[0, 0, 0, 0]], width: 19000, height: 12000 });
  await until(() => p.stats.freed === 1);
  expect(p.get("notice").textContent).toContain("暂无可取颜色");
  expect(p.codes()).toHaveLength(0);
  expect(p.get("save").disabled).toBe(true);
  expect(p.get("copy").disabled).toBe(true);
  expect(p.stats.samples.length).toBe(1);
  expect(Math.max(...p.stats.samples[0])).toBeLessThanOrEqual(384);
  expect(Math.max(p.get("preview").width, p.get("preview").height)).toBeLessThanOrEqual(1440);
  expect(p.stats.operations.length).toBe(0);
});

test("剪贴板未授权时保留可选文本，不虚报已复制，不显示私有异常", async () => {
  const p = mount({
    write: () => {
      throw Error("secret");
    },
  });
  await p.ready();
  p.get("copy").click();
  await until(() => p.get("notice").textContent.includes("手动复制"));
  const field = p.get("prompt");
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);
  expect(p.get("notice").textContent).not.toContain("已复制");
  expect(p.root.textContent).not.toContain("secret");
  expect(p.stats.copied.length).toBe(0);
});

test("解码失败可重试，宿主拒绝后清除旧预览，不能重提旧色板", async () => {
  const p = mount({
    bitmap: async (s) => {
      if (s.decoded === 1) throw Error("secret");
      return {
        width: 5,
        height: 1,
        close() {
          s.freed++;
        },
      };
    },
    commit: () => {
      throw Error("secret");
    },
  });
  await p.failed();
  expect(p.get("save").disabled).toBe(true);
  p.get("retry").click();
  await p.ready();
  p.get("save").click();
  await p.failed();
  expect(p.codes()).toHaveLength(0);
  expect(p.get("preview").width).toBe(0);
  expect(p.get("retry").hidden).toBe(true);
  expect(p.get("save").disabled).toBe(true);
  expect(p.root.textContent).not.toContain("secret");
});

test("编码失败不落图，编码时取消或更换面板，迟到的 PNG 无法提交", async () => {
  const p = mount({ encode: (cb) => cb(null) });
  await p.ready();
  p.get("save").click();
  await p.failed();
  expect(p.stats.operations.length).toBe(0);
  for (const cancel of [true, false]) {
    let release;
    const q = mount({
      encode: (cb) => {
        release = cb;
      },
    });
    await q.ready();
    q.get("save").click();
    await until(() => !!release);
    if (cancel) q.get("cancel").click();
    else q.root.replaceChildren();
    release(png);
    await Bun.sleep(0);
    expect(q.stats.operations.length).toBe(0);
  }
});

test("关闭后收到位图仍释放，原图与选区不再回填", async () => {
  let release;
  const p = mount({
    bitmap: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  await until(() => !!release);
  p.get("cancel").click();
  release({
    width: 20,
    height: 10,
    close() {
      p.stats.freed++;
    },
  });
  await until(() => p.stats.freed === 1);
  expect(p.codes()).toHaveLength(0);
  expect(p.stats.samples.length).toBe(0);
  expect(p.stats.operations.length).toBe(0);
});

test("实际宿主尺寸校验接受 4096、拒绝 4097，并释放解码资源", async () => {
  const prior = globalThis.createImageBitmap;
  let width = 4096,
    closed = 0;
  try {
    globalThis.createImageBitmap = async () => ({ width, height: 10, close: () => closed++ });
    const signal = new AbortController().signal;
    expect((await prepareCustomImage(png, signal)).aspect).toBe(409.6);
    width++;
    await expect(prepareCustomImage(png, signal)).rejects.toThrow();
    expect(closed).toBe(2);
  } finally {
    if (prior) globalThis.createImageBitmap = prior;
    else delete globalThis.createImageBitmap;
  }
});
