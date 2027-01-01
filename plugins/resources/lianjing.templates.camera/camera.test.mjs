import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("空间与机位模板保留原画布引用和提示词用途", () => {
  const pack = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(pack).sort(), [
    "author",
    "pluginId",
    "surface",
    "templates",
    "version",
  ]);
  assert.equal(pack.pluginId, "lianjing.templates.camera");
  assert.equal(pack.version, "1.0.1");
  assert.deepEqual(pack.author, { name: "quchenchen", url: "https://github.com/quchenchen/" });
  assert.equal(pack.surface, "canvas.imagePrompt.templates");
  const expected = [["multi_camera_nine_grid", "grid", "3x3"]];
  assert.equal(pack.templates.length, expected.length);
  pack.templates.forEach((item, i) => {
    const [id, icon, phrase] = expected[i];
    assert.deepEqual(Object.keys(item).sort(), ["group", "icon", "id", "name", "prompt", "usage"]);
    assert.equal(item.id, id);
    assert.equal(item.icon, icon);
    assert.equal(item.group, "空间与机位");
    assert.ok(item.name.trim() && item.usage.trim());
    assert.ok(item.prompt.includes(phrase), id);
  });
  assert.deepEqual(
    pack.templates[0].prompt.match(/KF\d+/g),
    Array.from({ length: 9 }, (_, i) => "KF" + (i + 1)),
  );
});

test("九格的景别与镜头时长按阅读顺序对应，保留原图方向", () => {
  const { templates } = JSON.parse(
    readFileSync(new URL("./manifest.json", import.meta.url), "utf8"),
  );
  const { prompt } = templates[0];
  const shots = Array.from(prompt.matchAll(/\[KF(\d+) \| (\d+)s \| ([\w-]+)\]/g), (m) =>
    m.slice(1),
  );
  assert.deepEqual(shots, [
    ["1", "3", "ELS"],
    ["2", "2", "LS"],
    ["3", "2", "MLS"],
    ["4", "2", "MS"],
    ["5", "2", "MCU"],
    ["6", "2", "CU"],
    ["7", "1", "ECU"],
    ["8", "2", "High-Angle"],
    ["9", "2", "Low-Angle"],
  ]);
  assert.match(prompt, /preserve the source image aspect ratio and orientation/);
});
