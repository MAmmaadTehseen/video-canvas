import styles from "./panel.css" with { type: "text" };

const hex = (r, g, b) =>
  "#" + [r, g, b].map((value) => Math.round(value).toString(16).padStart(2, "0")).join("");

/** 使用透明度权重，避免透明底图里的隐藏 RGB 主导色板。相同权重保留扫描顺序。 */
function extract(pixels) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (!a) continue;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const id = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    let bin = bins.get(id);
    if (!bin) {
      bin = { r: 0, g: 0, b: 0, weight: 0 };
      bins.set(id, bin);
    }
    bin.r += r * a;
    bin.g += g * a;
    bin.b += b * a;
    bin.weight += a;
  }
  return [...bins.values()]
    .sort((x, y) => y.weight - x.weight)
    .slice(0, 4)
    .map(({ r, g, b, weight }) => hex(r / weight, g / weight, b / weight));
}

function draw(canvas, source, limit) {
  const scale = Math.min(1, limit / Math.max(source.width, source.height));
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx;
}

function encode(values) {
  const board = document.createElement("canvas");
  board.width = 1000;
  board.height = 260;
  const ctx = board.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, board.width, board.height);
  ctx.font = "bold 26px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  values.forEach((value, i) => {
    const left = Math.round((i * board.width) / values.length),
      right = Math.round(((i + 1) * board.width) / values.length);
    ctx.fillStyle = value;
    ctx.fillRect(left, 0, right - left, 188);
    ctx.fillStyle = "black";
    ctx.fillText(value, (left + right) / 2, 224);
  });
  return new Promise((resolve) => board.toBlob(resolve, "image/png"));
}

/** canvas 采用 contain 布局。仅接受图像内的坐标，不把两侧留白钳成边缘像素。 */
function coordinates(canvas, event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
  if (!Number.isFinite(scale) || scale <= 0) return;
  const x = Math.floor(
    (event.clientX - rect.left - (rect.width - canvas.width * scale) / 2) / scale,
  );
  const y = Math.floor(
    (event.clientY - rect.top - (rect.height - canvas.height * scale) / 2) / scale,
  );
  if (x >= 0 && x < canvas.width && y >= 0 && y < canvas.height) return [x, y];
}

function palette({ root, image, commit, close, theme, locale }) {
  const t = (zh, en) => (locale?.startsWith("en") ? en : zh);
  root.innerHTML = `<style>${styles}</style><main>
 <section><figure>
 <div class="stage"><canvas width="0" height="0" id="preview" aria-label="${t("原图预览", "Image preview")}"></canvas></div>
 <figcaption>${t("点击图片将该颜色放到首位，最多保留四种颜色。", "Click the image to put a color first. Keep up to four colors.")}</figcaption>
 </figure>
 <aside><header><h2>${t("图片配色", "Image palette")}</h2>
 <button id="reset">${t("恢复推荐", "Reset")}</button></header>
 <div id="colors"></div>
 <label>${t("提示词", "Prompt")}<textarea id="prompt" rows="2" readonly spellcheck="false"></textarea></label>
 <button id="copy">${t("复制提示词", "Copy prompt")}</button>
 <p>${t("可粘贴到下一镜的图片或视频提示词中。", "Paste into the image or video prompt for your next shot.")}</p></aside>
 </section>
 <footer><div id="notice" role="status" aria-live="polite"></div>
 <button id="retry" hidden>${t("重新读取", "Retry")}</button><button id="cancel">${t("取消", "Cancel")}</button>
 <button id="save" class="primary" disabled>${t("另存色板", "Save palette")}</button>
 </footer></main>`;
  const panel = root.querySelector("main");
  panel.classList.toggle("dark", theme === "dark");
  const get = (id) => panel.querySelector("#" + id);
  const preview = get("preview"),
    colors = get("colors"),
    notice = get("notice"),
    prompt = get("prompt");
  let mode = "reading",
    values = [],
    suggested = [],
    context;
  const live = () => mode !== "closed" && panel.isConnected;
  function message(text, alert = false) {
    notice.textContent = text;
    notice.setAttribute("role", alert ? "alert" : "status");
  }
  function update() {
    const ready = mode === "ready" && values.length > 0;
    get("save").disabled = !ready;
    get("copy").disabled = !ready;
    get("reset").disabled = !ready || !suggested.length || values.join() === suggested.join();
    get("retry").hidden = mode !== "error";
    get("cancel").disabled = mode === "committing";
    colors.querySelectorAll("button").forEach((el) => {
      el.disabled = !ready;
    });
  }
  function release() {
    values = [];
    suggested = [];
    context = null;
    preview.width = preview.height = 0;
    colors.replaceChildren();
    prompt.value = "";
    update();
  }
  async function copy(field) {
    if (mode !== "ready" || !field.value) return;
    const snapshot = values;
    field.focus();
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      if (live() && mode === "ready" && snapshot === values) message(t("已复制", "Copied"));
    } catch {
      if (live() && mode === "ready" && snapshot === values)
        message(
          t(
            "已选中文字，请按 Ctrl / ⌘ + C 手动复制。",
            "Text selected. Press Ctrl / ⌘ + C to copy.",
          ),
        );
    }
  }
  function show(next) {
    values = next;
    colors.replaceChildren();
    for (const value of values) {
      const row = document.createElement("div");
      row.className = "swatch";
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.style.backgroundColor = value;
      const field = document.createElement("input");
      field.readOnly = true;
      field.value = value;
      field.setAttribute("aria-label", t("十六进制色值 ", "Hex ") + value);
      field.onclick = () => field.select();
      const button = document.createElement("button");
      button.textContent = t("复制", "Copy");
      button.setAttribute("aria-label", t("复制 ", "Copy ") + value);
      button.onclick = () => copy(field);
      row.append(chip, field, button);
      colors.append(row);
    }
    prompt.value = values.length
      ? t("参考配色：", "Color palette: ") + values.join(t("、", ", "))
      : "";
    update();
  }
  async function read() {
    mode = "reading";
    release();
    message(t("正在提取配色…", "Extracting colors…"));
    let bitmap;
    try {
      if (!(image instanceof Blob) || !image.size) throw Error();
      bitmap = await createImageBitmap(image, { imageOrientation: "from-image" });
      if (!live()) return;
      if (!(bitmap.width > 0 && bitmap.height > 0)) throw Error();
      const sample = document.createElement("canvas");
      const pixels = draw(sample, bitmap, 384).getImageData(0, 0, sample.width, sample.height).data;
      suggested = extract(pixels);
      context = draw(preview, bitmap, 1440);
      mode = "ready";
      show(suggested);
      message(
        suggested.length
          ? t("色值来自图片采样，可直接复制。", "Sampled colors are ready to copy.")
          : t("暂无可取颜色", "No visible colors."),
      );
    } catch {
      if (!live()) return;
      mode = "error";
      release();
      message(t("读取图片失败，请重试。", "Could not read the image. Retry."), true);
    } finally {
      bitmap?.close();
    }
  }
  preview.onclick = (event) => {
    if (mode !== "ready" || !context) return;
    const point = coordinates(preview, event);
    if (!point) return;
    const [r, g, b, a] = context.getImageData(...point, 1, 1).data;
    if (!a) {
      message(
        t("该位置完全透明，请选择其他位置。", "This area is transparent. Choose another pixel."),
      );
      return;
    }
    const value = hex(r, g, b);
    show([value, ...values.filter((v) => v !== value)].slice(0, 4));
    message(t("已选色值 ", "Selected ") + value);
  };
  get("reset").onclick = () => {
    show(suggested);
    message(t("已恢复推荐配色", "Palette reset."));
  };
  get("copy").onclick = () => copy(prompt);
  get("retry").onclick = () => {
    if (mode === "error") void read();
  };
  get("save").onclick = async () => {
    if (mode !== "ready" || !values.length) return;
    mode = "encoding";
    update();
    message(t("正在生成色板…", "Creating palette…"));
    try {
      const output = await encode(values);
      if (!live()) return;
      if (!(output instanceof Blob) || output.type !== "image/png" || !output.size) throw Error();
      mode = "committing";
      update();
      message(t("正在另存…", "Saving…"));
      await commit({
        type: "create-node",
        image: output,
        label: t("色板", "Palette"),
        linkFromSource: true,
      });
      mode = "closed";
      release();
    } catch {
      if (!live()) return;
      if (mode === "committing") {
        mode = "rejected";
        release();
        message(
          t(
            "未能保存。请检查原图与授权，关闭后重新打开。",
            "Check the source and permissions, then reopen.",
          ),
          true,
        );
      } else {
        mode = "ready";
        update();
        message(t("色板编码失败，请重试。", "Could not encode the palette. Retry."), true);
      }
    }
  };
  get("cancel").onclick = () => {
    if (!live() || mode === "committing") return;
    mode = "closed";
    release();
    close();
  };
  window.addEventListener(
    "pagehide",
    () => {
      mode = "closed";
      release();
    },
    { once: true },
  );
  void read();
}
definePluginUI(1, { palette });
