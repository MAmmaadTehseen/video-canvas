import { thumbTimes, stepFrameTime, canStageFrame, MAX_STAGED_FRAMES } from "./timing.js";
import styles from "./panel.css" with { type: "text" };

/** 缩略图由宿主按 count 重新分段。必须对最终数量重算所有中点。 */
function timeline({ duration, frameRate }) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const estimate =
    Number.isFinite(frameRate) && frameRate > 0
      ? Math.max(1, Math.floor(frameRate * duration))
      : 32;
  for (let count = Math.min(32, estimate); count > 0; count--) {
    const times = thumbTimes(duration, count);
    if (
      times.every((t, i) => t < duration && (!i || canStageFrame([{ time: times[i - 1] }], t).ok))
    )
      return times;
  }
  return [];
}

function stamp(time) {
  const ms = Math.round(time * 1000);
  const pad = (n, width = 2) => String(n).padStart(width, "0");
  return (
    pad(Math.floor(ms / 60000)) + ":" + pad(Math.floor(ms / 1000) % 60) + "." + pad(ms % 1000, 3)
  );
}

/** 仅在等长时对比，最多同时读取两段 64 KiB。取消后不继续申请下一段。 */
async function sameBytes(left, right, active) {
  if (left.size !== right.size) return false;
  const step = 64 * 1024;
  for (let offset = 0; offset < left.size; offset += step) {
    if (!active()) return false;
    const a = new Uint8Array(await left.slice(offset, offset + step).arrayBuffer());
    if (!active()) return false;
    const b = new Uint8Array(await right.slice(offset, offset + step).arrayBuffer());
    if (!active()) return false;
    if (a.length !== b.length || a.length !== Math.min(step, left.size - offset))
      throw Error("Incomplete frame");
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  }
  return true;
}

/** 只与各组第一张比较，组内存储原选取顺序，避免保留第二份原图。 */
async function groupFrames(frames, active) {
  const groups = [];
  for (const [index, frame] of frames.entries()) {
    let group;
    for (const candidate of groups) {
      if (!active()) return [];
      if (await sameBytes(frames[candidate[0]].image, frame.image, active)) {
        group = candidate;
        break;
      }
    }
    if (group) group.push(index);
    else groups.push([index]);
  }
  return groups;
}

function pick({ root, api, context, commit, close, theme, locale }) {
  const t = (zh, en) => (locale?.startsWith("en") ? en : zh);
  root.innerHTML = `<style>${styles}</style><main>
 <section><article>
 <div class="preview"><video muted playsinline preload="metadata"></video><output id="stamp"></output></div>
 <input type="range" id="seek" min="0" step="any" value="0" aria-label="${t("定位时间", "Seek")}">
 <div class="line">
 <button id="start">${t("开头", "Start")}</button><button id="prev" aria-label="${t("后退 1/30 秒", "Back 1/30 s")}">−1/30 s</button>
 <label><input id="seconds" type="number" min="0" step="0.001" value="0" aria-label="${t("时间点（秒）", "Time in seconds")}"> ${t("秒", "s")}</label>
 <button id="next" aria-label="${t("前进 1/30 秒", "Forward 1/30 s")}">+1/30 s</button><button id="end">${t("末尾", "End")}</button>
 <button id="add">${t("选取当前画面", "Add current frame")}</button></div>
 <small id="info"></small>
 <div id="strip" role="group" aria-label="${t("点击缩略图选择或取消", "Toggle thumbnails")}"></div>
 </article>
 <aside><h2>${t("已选画面", "Selected frames")} <span id="count"></span></h2>
 <p>${t("点击缩略图选取，按选择顺序另存。点击已选时间可回看。", "Select thumbnails in output order. Click a selected time to review.")}</p>
 <ol id="chosen"></ol>
 <p>${t("结果会连回原视频，可在画布上用作下一镜的参考图。", "Results link to this video. Use them as references for your next shot.")}</p>
 </aside></section>
 <footer><div role="status" aria-live="polite" id="notice"></div>
 <button id="retry" hidden>${t("重新读取", "Retry")}</button><button id="cancel">${t("取消", "Cancel")}</button>
 <button id="back" hidden>${t("返回调整", "Edit selection")}</button>
 <button id="keep-all" hidden></button>
 <button id="save-unique" class="primary" hidden></button>
 <button id="save" class="primary" disabled>${t("另存为图片", "Save as images")}</button></footer></main>`;
  const byId = (id) => root.querySelector("#" + id);
  const player = root.querySelector("video"),
    strip = byId("strip"),
    chosen = byId("chosen");
  const seek = byId("seek"),
    seconds = byId("seconds"),
    notice = byId("notice");
  root.querySelector("main").classList.toggle("dark", theme === "dark");
  let duration = 0,
    cursor = 0,
    mode = "loading",
    selected = [],
    valid = true;
  let pending;
  const urls = [];
  const url = (blob) => {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    return u;
  };
  const live = () => mode !== "closed" && player.isConnected;
  const writable = () => live() && context?.mediaType === "video" && context.readOnly === false;
  const message = (text, alert = false) => {
    notice.textContent = text;
    notice.setAttribute("role", alert ? "alert" : "status");
  };
  function reset() {
    pending = undefined;
    player.removeAttribute("src");
    strip.replaceChildren();
    chosen.replaceChildren();
    selected = [];
    for (const u of urls.splice(0)) URL.revokeObjectURL(u);
    byId("stamp").textContent = "";
    byId("info").textContent = "";
  }
  function update() {
    const idle = mode === "ready";
    root.querySelectorAll("section button,section input").forEach((el) => {
      el.disabled = !idle;
    });
    byId("count").textContent = selected.length + " / " + MAX_STAGED_FRAMES;
    byId("save").disabled = !idle || !selected.length;
    byId("save").hidden = mode === "review";
    for (const id of ["back", "save-unique", "keep-all"]) byId(id).hidden = mode !== "review";
    byId("add").disabled = !idle || !valid;
    byId("cancel").disabled = mode === "committing";
    byId("retry").hidden = mode !== "failed";
  }
  function fail() {
    if (!live()) return;
    mode = "failed";
    reset();
    update();
    message(
      t(
        "无法读取或保存。请检查原视频和授权后重试。",
        "Check the source and permissions, then retry.",
      ),
      true,
    );
  }
  function move(time) {
    if (mode !== "ready") return;
    valid = Number.isFinite(time) && time >= 0 && time <= duration;
    byId("add").disabled = !valid;
    if (!valid) {
      message(t("请输入视频范围内的秒数", "Enter a time within the video."), true);
      return;
    }
    cursor = time;
    seek.value = String(time);
    seconds.value = String(Number(time.toFixed(6)));
    byId("stamp").textContent = stamp(time);
    player.currentTime = time;
    message(
      time === duration
        ? t("末尾按可解码位置定位，请核对画面。", "Check the last decodable image.")
        : t("不同时间可能显示相同画面。", "Different times may show the same image."),
    );
  }
  function button(label, click) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = click;
    return b;
  }
  function redraw() {
    chosen.replaceChildren();
    selected.forEach(({ time }, index) => {
      const li = document.createElement("li");
      const remove = button("×", () => {
        selected.splice(index, 1);
        redraw();
        message(t("已移除", "Removed"));
      });
      remove.setAttribute("aria-label", t("移除 ", "Remove ") + stamp(time));
      li.append(
        button(index + 1 + " · " + stamp(time), () => move(time)),
        remove,
      );
      chosen.append(li);
    });
    for (const b of strip.children) {
      const order = selected.findIndex((s) => s.time === Number(b.dataset.time)) + 1;
      b.setAttribute("aria-pressed", String(order > 0));
      b.dataset.order = String(order);
    }
    update();
  }
  function add(time, toggle = false) {
    if (mode !== "ready" || !valid) return;
    const index = selected.findIndex((s) => s.time === time);
    if (toggle && index >= 0) {
      selected.splice(index, 1);
      redraw();
      return;
    }
    const check = canStageFrame(selected, time);
    if (!check.ok) {
      message(
        check.reason === "limit"
          ? t("一次最多选 9 张", "Select up to 9 images.")
          : t("与已选时间相差不足 15 毫秒", "Within 15 ms of an existing selection."),
        true,
      );
      return;
    }
    selected.push({ time });
    redraw();
  }

  /** V2 同一会话仅允许一个在途调用。先完整读取预览，最终确认后再依次读取 PNG。 */
  async function load() {
    mode = "loading";
    reset();
    update();
    message(t("正在读取视频…", "Reading video…"));
    try {
      if (
        !writable() ||
        !["metadata", "read", "thumbnails", "frame"].every((k) => typeof api?.[k] === "function") ||
        typeof commit !== "function"
      )
        return fail();
      const meta = await api.metadata();
      if (!writable()) return fail();
      const times = timeline(meta);
      if (!times.length) return fail();
      const source = await api.read();
      if (!writable() || !(source instanceof Blob) || !source.size) return fail();
      message(t("正在准备缩略图…", "Preparing thumbnails…"));
      const thumbs = await api.thumbnails({ count: times.length });
      if (!writable() || !Array.isArray(thumbs) || thumbs.length !== times.length) return fail();
      duration = meta.duration;
      seek.max = seconds.max = String(duration);
      player.src = url(source);
      for (const [i, time] of times.entries()) {
        const blob = thumbs[i];
        if (!(blob instanceof Blob) || !blob.size || blob.type !== "image/jpeg") return fail();
        const b = button(stamp(time), () => {
          move(time);
          add(time, true);
        });
        b.dataset.time = String(time);
        const img = document.createElement("img");
        img.alt = "";
        img.src = url(blob);
        b.prepend(img);
        strip.append(b);
      }
      byId("info").textContent =
        stamp(duration) +
        " · " +
        t(
          "左右键微调，按住 Shift 移动 1 秒。",
          "Use arrow keys to adjust or Shift + arrow to move 1 s.",
        );
      mode = "ready";
      move(0);
      redraw();
    } catch {
      fail();
    }
  }
  async function save() {
    if (mode !== "ready" || !selected.length) return;
    if (!writable()) return fail();
    mode = "extracting";
    update();
    try {
      const frames = selected.slice(),
        operations = [];
      for (const [i, { time }] of frames.entries()) {
        if (
          !writable() ||
          !Number.isFinite(time) ||
          time < 0 ||
          time > duration ||
          !canStageFrame(frames.slice(0, i), time).ok
        )
          return fail();
        message(t("正在提取 ", "Extracting ") + (i + 1) + " / " + frames.length);
        const image = await api.frame({ time });
        if (
          !writable() ||
          !(image instanceof Blob) ||
          image.type !== "image/png" ||
          !image.size ||
          image.size > 20 * 1024 * 1024
        )
          return fail();
        operations.push({ time, image });
      }
      message(t("正在核对画面…", "Checking frames…"));
      const groups = await groupFrames(operations, writable);
      if (!writable() || !groups.length) return fail();
      const repeats = groups.filter((group) => group.length > 1);
      if (!repeats.length) return submit(operations);
      pending = { operations, groups };
      mode = "review";
      update();
      const detail = repeats
        .map((group) => {
          const order = group.map((i) => i + 1).join(t("、", ", "));
          return t("第 " + order + " 张画面相同。", "Frames " + order + " are identical. ");
        })
        .join("");
      message(
        detail +
          t(
            "仅存不同画面会保留每组第一张。",
            "Saving unique frames keeps the first of each group.",
          ),
        true,
      );
      byId("keep-all").textContent = t("全部保留", "Keep all") + " (" + operations.length + ")";
      byId("save-unique").textContent =
        t("仅存不同画面", "Save unique") + " (" + groups.length + ")";
      byId("back").focus();
    } catch {
      fail();
    }
  }

  async function submit(frames) {
    if (!writable() || !frames.length) return fail();
    mode = "committing";
    pending = undefined;
    update();
    message(t("正在另存…", "Saving…"));
    try {
      const operations = frames.map(({ time, image }, i) => ({
        type: "create-node",
        mediaType: "image",
        image,
        label: t("画面 ", "Frame ") + (i + 1) + " · " + stamp(time),
        linkFromSource: true,
      }));
      await commit({ type: "batch", operations });
      mode = "closed";
      reset();
    } catch {
      fail();
    }
  }
  byId("keep-all").onclick = () => {
    if (mode === "review" && pending) void submit(pending.operations);
  };
  byId("save-unique").onclick = () => {
    if (mode !== "review" || !pending) return;
    const { operations, groups } = pending;
    void submit(groups.map(([i]) => operations[i]));
  };
  byId("back").onclick = () => {
    if (mode !== "review") return;
    pending = undefined;
    mode = "ready";
    update();
    message(t("已保留时间点，请调整后再另存。", "Adjust your selection before saving."));
    byId("save").focus();
  };
  seek.oninput = () => move(seek.valueAsNumber);
  seconds.onchange = () => move(seconds.valueAsNumber);
  seconds.onkeydown = (e) => {
    if (e.key === "Enter") move(seconds.valueAsNumber);
  };
  byId("start").onclick = () => move(0);
  byId("end").onclick = () => move(duration);
  const step = (dir, big) => move(stepFrameTime(cursor, dir, big, duration));
  byId("prev").onclick = () => step(-1, false);
  byId("next").onclick = () => step(1, false);
  root.onkeydown = (e) => {
    if (
      e.target === seconds ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey ||
      !["ArrowLeft", "ArrowRight"].includes(e.key)
    )
      return;
    e.preventDefault();
    step(e.key === "ArrowLeft" ? -1 : 1, e.shiftKey);
  };
  byId("add").onclick = () => add(cursor);
  byId("save").onclick = save;
  byId("cancel").onclick = () => {
    if (mode === "closed" || mode === "committing") return;
    mode = "closed";
    reset();
    close();
  };
  byId("retry").onclick = () => {
    if (mode === "failed") void load();
  };
  window.addEventListener(
    "pagehide",
    () => {
      mode = "closed";
      reset();
    },
    { once: true },
  );
  void load();
}
definePluginUI(2, { pick });
