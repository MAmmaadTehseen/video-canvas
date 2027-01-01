import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("设定图模板保留原画布引用和提示词用途", () => {
  const pack = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(pack).sort(), [
    "author",
    "pluginId",
    "surface",
    "templates",
    "version",
  ]);
  assert.equal(pack.pluginId, "lianjing.templates.sheets");
  assert.equal(pack.version, "1.0.1");
  assert.deepEqual(pack.author, { name: "quchenchen", url: "https://github.com/quchenchen/" });
  assert.equal(pack.surface, "canvas.imagePrompt.templates");
  const expected = [
    ["character_face_three_view", "user", "three-view face"],
    ["character_three_view_generation", "user", "front, side, and back"],
    ["character_four_view_generation", "user", "four-view character sheet"],
    ["product_three_view", "box", "same product"],
  ];
  assert.equal(pack.templates.length, expected.length);
  pack.templates.forEach((item, i) => {
    const [id, icon, phrase] = expected[i];
    assert.deepEqual(Object.keys(item).sort(), ["group", "icon", "id", "name", "prompt", "usage"]);
    assert.equal(item.id, id);
    assert.equal(item.icon, icon);
    assert.equal(item.group, "设定图");
    assert.ok(item.name.trim() && item.usage.trim());
    assert.ok(item.prompt.includes(phrase), id);
  });
});
