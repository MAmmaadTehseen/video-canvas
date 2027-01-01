import { test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { JSDOM } from "../../web/node_modules/jsdom";
import { checkVideoRequest, readVideoResult } from "../../web/src/product-plugins/video";
import { thumbTimes } from "../../web/src/utils/canvas/trim";
import { canStageFrame, MAX_STAGED_FRAMES, stepFrameTime } from "../../web/src/utils/canvas/frame";

const archive = process.env.FRAME_PICK_ZIP;
const file = (path) => execFileSync("unzip", ["-p", archive, path], { encoding: "utf8" });
const permissions = [
  "canvas.video.read",
  "canvas.video.metadata",
  "canvas.video.thumbnails",
  "canvas.video.frame",
  "canvas.asset.create",
  "canvas.node.create",
  "canvas.history.commit",
];
const metadata = { duration: 4, frameRate: 24, width: 384, height: 216, hasAudio: false };
const video = new Blob(["source"], { type: "video/webm" });
const thumb = new Blob(["thumb"], { type: "image/jpeg" });
const png = new Blob(["frame"], { type: "image/png" });
const until = async (check) => {
  const stop = Date.now() + 2500;
  while (!check()) {
    if (Date.now() > stop) throw Error("等待面板超时");
    await Bun.sleep(5);
  }
};

// 打包不引入宿主。测试直接与画布中的公开时间规则对照。
const loadTiming = () => import("../candidates/community.frame-pick/1.0.2/timing.js");

test("仅新版增加包作者署名，原版清单和权限保持不变", () => {
  const readManifest = (version) =>
    JSON.parse(
      readFileSync(
        new URL(`../candidates/community.frame-pick/${version}/manifest.json`, import.meta.url),
        "utf8",
      ),
    );
  const original = readManifest("1.0.2");
  expect(original.version).toBe("1.0.2");
  expect(original).not.toHaveProperty("author");
  const updated = readManifest("1.0.3");
  expect(updated).toEqual({
    ...original,
    version: "1.0.3",
    author: { name: "quchenchen", url: "https://github.com/quchenchen/" },
  });
  const manifest = JSON.parse(file("manifest.json"));
  expect(manifest).toEqual(manifest.version === original.version ? original : updated);
});

test("时间对齐 · 分段中点按宿主精度舍入，空时长或空分段不给出时刻", async () => {
  const timing = await loadTiming();
  for (const duration of [0, 0.001, 0.03, 0.1, 1, 3.875, 59.94, 7200.005]) {
    for (const count of [0, 1, 2, 3, 9, 17, 32]) {
      expect(timing.thumbTimes(duration, count)).toEqual(thumbTimes(duration, count));
    }
  }
});

test("时间对齐 · 暂存区遵循 15 毫秒边界，满九张时优先报告上限", async () => {
  const timing = await loadTiming();
  expect(timing.MAX_STAGED_FRAMES).toBe(MAX_STAGED_FRAMES);
  const full = Array.from({ length: MAX_STAGED_FRAMES }, (_, time) => ({ time }));
  for (const staged of [[], [{ time: 0 }], [{ time: 1 }, { time: 0 }], full]) {
    for (const time of [0, 0.014999, 0.015, 0.015001, 1 / 60, 1 / 30, 0.999, 11]) {
      expect(timing.canStageFrame(staged, time)).toEqual(canStageFrame(staged, time));
    }
  }
});

test("时间对齐 · 方向键与 Shift 步进遵循宿主的前后边界", async () => {
  const timing = await loadTiming();
  for (const duration of [-1, 0, 0.01, 3.875, 59.94]) {
    for (const time of [0, 0.02, 1.425, duration]) {
      for (const direction of [-1, 1]) {
        for (const big of [false, true]) {
          expect(timing.stepFrameTime(time, direction, big, duration)).toBe(
            stepFrameTime(time, direction, big, duration),
          );
        }
      }
    }
  }
});

test("真实 ZIP 只为当前视频注册一次 V2 挑帧，没有读取选择、替换或剪辑权限", () => {
  expect(
    execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" }).trim().split("\n").sort(),
  ).toEqual(["dist/main.js", "manifest.json", "ui/panel.json"]);
  const manifest = JSON.parse(file("manifest.json"));
  expect(manifest).toMatchObject({
    pluginId: "community.frame-pick",
    hostRange: "=0.8.5",
    schemaVersion: 2,
    sdkVersion: 2,
    permissions,
    entry: "dist/main.js",
    ui: "ui/panel.json",
  });
  expect(manifest.contributions).toEqual([
    {
      surface: "canvas.nodeToolbar",
      nodeTypes: ["video"],
      actionId: "pick",
      panel: "pick",
      label: "挑帧",
      icon: "proportions",
    },
  ]);
  expect(JSON.parse(file("ui/panel.json"))).toEqual({
    id: "pick",
    actionId: "pick",
    layout: "custom",
    controls: [],
  });
});

function mount({
  meta = metadata,
  overrides = {},
  context = {},
  reject = false,
  missing = "",
} = {}) {
  const { window } = new JSDOM("<main></main>");
  const root = window.document.querySelector("main");
  const calls = [],
    commits = [],
    live = new Set();
  let active = false,
    closed = 0,
    registered;
  const urls = {
    createObjectURL(blob) {
      const url = URL.createObjectURL(blob);
      live.add(url);
      return url;
    },
    revokeObjectURL(url) {
      live.delete(url);
      URL.revokeObjectURL(url);
    },
  };
  runInNewContext(
    file("dist/main.js"),
    {
      window,
      document: window.document,
      Blob,
      URL: urls,
      definePluginUI(version, actions) {
        expect(version).toBe(2);
        expect(registered).toBeUndefined();
        registered = actions;
      },
    },
    { timeout: 2000 },
  );
  expect(Object.keys(registered)).toEqual(["pick"]);
  const defaults = {
    metadata: () => meta,
    read: () => video,
    thumbnails: ({ count }) => Array(count).fill(thumb),
    frame: ({ time }) => new Blob([String(time)], { type: "image/png" }),
  };
  const api = {};
  for (const method of Object.keys(defaults)) {
    if (method === missing) continue;
    api[method] = async (input = {}) => {
      if (active) throw Error("宿主只支持串行");
      active = true;
      try {
        checkVideoRequest(method, input, meta.duration, permissions);
        calls.push([method, input]);
        return await (overrides[method] ?? defaults[method])(input);
      } finally {
        active = false;
      }
    };
  }
  const state = { mediaType: "video", readOnly: false, ...meta, ...context };
  const value = registered.pick({
    root,
    video,
    api,
    context: state,
    theme: "dark",
    locale: "zh-CN",
    close: () => closed++,
    commit: async (result) => {
      expect(active).toBe(false);
      const items = readVideoResult(result, permissions);
      commits.push({ result, items });
      if (reject) throw Error("宿主原始错误");
    },
  });
  expect(value).toBeUndefined();
  const find = (key) => root.querySelector("#" + key);
  const thumbs = () => [...root.querySelectorAll("#strip button")];
  return {
    root,
    find,
    thumbs,
    calls,
    commits,
    live,
    window,
    state,
    closed: () => closed,
    ready: () => until(() => thumbs().length > 0),
    failed: () => until(() => find("notice").getAttribute("role") === "alert"),
  };
}

test("先探测再按最终数量取图，按选中顺序仅提交一次，权限不足由实际宿主拒绝", async () => {
  const p = mount();
  await p.ready();
  expect(p.calls).toEqual([
    ["metadata", {}],
    ["read", {}],
    ["thumbnails", { count: 32 }],
  ]);
  const times = thumbTimes(4, 32);
  const buttons = p.thumbs();
  expect(buttons.map((x) => Number(x.dataset.time))).toEqual(times);
  for (const i of [31, 0, 8]) buttons[i].click();
  expect(p.calls.length).toBe(3);
  p.find("save").click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(p.calls.slice(3)).toEqual([31, 0, 8].map((i) => ["frame", { time: times[i] }]));
  const { result, items } = p.commits[0];
  expect(result.type).toBe("batch");
  expect(items.length).toBe(3);
  for (const op of items) {
    expect(op.type).toBe("create-node");
    expect(op.mediaType).toBe("image");
    expect(await op.image.text()).toBe(String(times[[31, 0, 8][items.indexOf(op)]]));
    expect(op.linkFromSource).toBe(true);
  }
  for (const perm of permissions) {
    const grants = permissions.filter((x) => x !== perm);
    if (perm.startsWith("canvas.video.") && perm !== "canvas.video.read") {
      const [method, input] = p.calls.find(([name]) => "canvas.video." + name === perm);
      expect(() => checkVideoRequest(method, input, 4, grants)).toThrow();
    } else expect(() => readVideoResult(result, grants)).toThrow();
  }
  expect(p.live.size).toBe(0);
});

test("极短片缩至两个中点，时间戳可区分，近邻拒绝，步进不越界，可移除并重新选择", async () => {
  const p = mount({ meta: { ...metadata, duration: 0.1 } });
  await p.ready();
  expect(p.calls[2][1]).toEqual({ count: 2 });
  expect(p.thumbs().map((x) => Number(x.dataset.time))).toEqual([0.03, 0.08]);
  expect(p.thumbs().map((x) => x.textContent)).toEqual([
    expect.stringContaining("00:00.030"),
    expect.stringContaining("00:00.080"),
  ]);
  p.thumbs()[0].click();
  const range = p.find("seek");
  range.value = "0.04";
  range.dispatchEvent(new p.window.Event("input"));
  p.find("add").click();
  expect(p.find("notice").textContent).toContain("15");
  p.find("next").click();
  expect(Number(range.value)).toBeCloseTo(stepFrameTime(0.04, 1, false, 0.1));
  p.root.dispatchEvent(
    new p.window.KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }),
  );
  expect(Number(range.value)).toBeCloseTo(0.1);
  p.find("chosen").querySelector("button:last-child").click();
  expect(p.find("save").disabled).toBe(true);
  p.find("add").click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(p.calls.at(-1)).toEqual(["frame", { time: 0.1 }]);
});

test("上限九张，可取消勾选和补选，第十张不会落图", async () => {
  const p = mount();
  await p.ready();
  for (const b of p.thumbs().slice(0, 10)) b.click();
  expect(p.find("notice").textContent).toContain("9");
  p.thumbs()[3].click();
  p.thumbs()[10].click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(p.commits[0].items.length).toBe(9);
  expect(p.calls.at(-1)[1].time).toBe(thumbTimes(4, 32)[10]);
});

test("无能力、只读、时长异常或缩略图数量不对时不能提交，也不回显宿主错误", async () => {
  for (const config of [
    ...["metadata", "read", "frame", "thumbnails"].map((missing) => ({ missing })),
    { context: { readOnly: true } },
    { meta: { ...metadata, duration: Infinity } },
    { overrides: { thumbnails: () => [thumb] } },
    {
      overrides: {
        metadata: () => {
          throw Error("宿主原始错误");
        },
      },
    },
  ]) {
    const p = mount(config);
    await p.failed();
    expect(p.find("save").disabled).toBe(true);
    expect(p.root.textContent).not.toContain("宿主原始错误");
    expect(p.commits.length).toBe(0);
    expect(p.live.size).toBe(0);
  }
});

test("慢读取不阻塞挂载，取消后丢弃迟到的缩略图和原尺寸帧", async () => {
  for (const method of ["thumbnails", "frame"]) {
    let release;
    const p = mount({
      overrides: {
        [method]: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      },
    });
    if (method === "frame") {
      await p.ready();
      p.thumbs()[0].click();
      p.find("save").click();
    }
    await until(() => !!release);
    p.find("cancel").click();
    release(method === "frame" ? png : Array(32).fill(thumb));
    await Bun.sleep(0);
    expect(p.closed()).toBe(1);
    expect(p.commits).toHaveLength(0);
    expect(p.live.size).toBe(0);
  }
});

test("第二帧损坏整次停止，重新读取可恢复，宿主撤权后清空预览", async () => {
  let n = 0;
  const p = mount({ overrides: { frame: () => (++n === 2 ? thumb : png) } });
  await p.ready();
  p.thumbs()[0].click();
  p.thumbs()[1].click();
  p.find("save").click();
  await p.failed();
  expect(p.commits.length).toBe(0);
  expect(p.live.size).toBe(0);
  p.find("retry").click();
  await p.ready();
  expect(p.find("save").disabled).toBe(true);
  p.find("cancel").click();
  const q = mount({ reject: true });
  await q.ready();
  q.thumbs()[1].click();
  q.find("save").click();
  await q.failed();
  expect(q.thumbs()).toHaveLength(0);
  expect(q.live.size).toBe(0);
  expect(q.root.textContent).not.toContain("宿主原始错误");
});
test("可快速定位开头和末尾，可输入秒数，选取顺序可见且与结果一致", async () => {
  const p = mount();
  await p.ready();
  p.find("end").click();
  p.find("add").click();
  p.find("start").click();
  p.find("add").click();
  const seconds = p.find("seconds");
  seconds.value = "1.237";
  seconds.dispatchEvent(new p.window.Event("change"));
  p.find("add").click();
  expect([...p.find("chosen").querySelectorAll("li")].map((li) => li.textContent)).toEqual(
    ["00:04.000", "00:00.000", "00:01.237"].map((t) => expect.stringContaining(t)),
  );
  seconds.value = "6";
  seconds.dispatchEvent(new p.window.Event("change"));
  expect(p.find("add").disabled).toBe(true);
  p.find("start").click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(p.calls.slice(3).map(([, args]) => args.time)).toEqual([4, 0, 1.237]);
});

test("取帧时切换为只读，已返回的图片也不能继续提交", async () => {
  let release;
  const p = mount({
    overrides: {
      frame: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    },
  });
  await p.ready();
  p.thumbs()[1].click();
  p.thumbs()[2].click();
  p.find("save").click();
  await until(() => !!release);
  p.state.readOnly = true;
  release(png);
  await p.failed();
  expect(p.calls.filter(([method]) => method === "frame")).toHaveLength(1);
  expect(p.commits.length).toBe(0);
  expect(p.live.size).toBe(0);
});

const frameBlob = (bytes) => new Blob([bytes], { type: "image/png" });
const repeated = async (config = {}) => {
  const p = mount({
    overrides: { frame: ({ time }) => frameBlob(String(Math.floor(time * 24))) },
    ...config,
  });
  await p.ready();
  p.find("start").click();
  p.find("add").click();
  p.find("next").click();
  p.find("add").click();
  p.find("save").click();
  await until(() => p.commits.length > 0 || p.find("keep-all")?.hidden === false);
  expect(p.commits.length).toBe(0);
  expect(p.find("notice").textContent).toContain("第 1、2 张");
  expect(p.calls.slice(3)).toEqual([
    ["frame", { time: 0 }],
    ["frame", { time: 1 / 30 }],
  ]);
  return p;
};
test("24 fps 的 0 秒与 1/30 秒内容相同，明确确认保留两张且不重新取帧", async () => {
  const p = await repeated();
  p.find("keep-all").click();
  p.find("keep-all").click();
  await until(() => p.commits.length === 1 && p.live.size === 0);
  expect(p.commits[0].items).toHaveLength(2);
  expect(p.calls).toHaveLength(5);
  expect(p.commits[0].items[1].label).toContain("00:00.033");
  expect(p.live.size).toBe(0);
});
test("跨组重复可只保留每组首张，按原选择顺序重新编号，大小相同但内容不同不会合并", async () => {
  const frames = ["aa", "bb", "aa", "cc", "bb", "aa"].map(frameBlob);
  let n = 0;
  const p = mount({ overrides: { frame: () => frames[n++] } });
  await p.ready();
  for (const b of p.thumbs().slice(0, 6)) b.click();
  p.find("save").click();
  await until(() => p.commits.length > 0 || p.find("save-unique")?.hidden === false);
  expect(p.commits).toHaveLength(0);
  expect(p.find("notice").textContent).toContain("第 1、3、6 张");
  expect(p.find("notice").textContent).toContain("第 2、5 张");
  p.find("save-unique").click();
  await until(() => p.commits.length === 1);
  expect(p.commits[0].items.map((x) => x.image)).toEqual([frames[0], frames[1], frames[3]]);
  expect(p.commits[0].items[2].label).toContain("画面 3");
  expect(n).toBe(6);
});
test("复核时可返回选择、取消或遇到只读状态，不落旧图", async () => {
  const p = await repeated();
  p.find("back").click();
  expect(p.find("save").disabled).toBe(false);
  expect(p.find("keep-all").hidden).toBe(true);
  p.find("chosen").querySelector("button:last-child").click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(p.commits[0].items.length).toBe(1);
  const q = await repeated();
  q.find("cancel").click();
  q.find("keep-all").click();
  expect(q.commits.length).toBe(0);
  expect(q.live.size).toBe(0);
  const r = await repeated();
  r.state.readOnly = true;
  r.find("save-unique").click();
  await r.failed();
  expect(r.commits.length).toBe(0);
  expect(r.live.size).toBe(0);
});
test("按块比对至末字节，不把等长同前缀判成重复，不读整份大图", async () => {
  let max = 0,
    count = 0;
  class Tracked extends Blob {
    slice(a, b) {
      max = Math.max(max, b - a);
      count++;
      return super.slice(a, b);
    }
    async arrayBuffer() {
      throw Error("不应整图读取");
    }
  }
  const p = mount({
    overrides: {
      frame: ({ time }) =>
        new Tracked([new Uint8Array(196608), time < 1 ? "x" : "y"], { type: "image/png" }),
    },
  });
  await p.ready();
  p.thumbs()[0].click();
  p.thumbs()[31].click();
  p.find("save").click();
  await until(() => p.commits.length === 1);
  expect(count).toBeGreaterThan(2);
  expect(max).toBeLessThanOrEqual(65536);
  expect(p.commits[0].items).toHaveLength(2);
});
test("分块读取中取消，迟到结果不唤起确认或提交", async () => {
  let release;
  class Slow extends Blob {
    slice() {
      return {
        arrayBuffer: () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      };
    }
  }
  const p = mount({ overrides: { frame: () => new Slow(["a"], { type: "image/png" }) } });
  await p.ready();
  p.thumbs()[0].click();
  p.thumbs()[1].click();
  p.find("save").click();
  await until(() => release || p.commits.length);
  expect(p.commits.length).toBe(0);
  p.find("cancel").click();
  release(new ArrayBuffer(1));
  await Bun.sleep(0);
  expect(p.live.size).toBe(0);
  expect(p.commits.length).toBe(0);
  expect(p.find("keep-all").hidden).toBe(true);
});
