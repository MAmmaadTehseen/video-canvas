import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("空间与机位模板保留原画布引用和提示词用途", () => {
  const pack = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(pack).sort(), ["pluginId", "surface", "templates", "version"]);
  assert.equal(pack.pluginId, "lianjing.templates.camera");
  assert.equal(pack.version, "1.0.0");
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
