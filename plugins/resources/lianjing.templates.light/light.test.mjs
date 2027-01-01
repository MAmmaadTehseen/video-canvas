import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("质感调节模板保留原画布引用和提示词用途", () => {
  const pack = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(pack).sort(), [
    "author",
    "pluginId",
    "surface",
    "templates",
    "version",
  ]);
  assert.equal(pack.pluginId, "lianjing.templates.light");
  assert.equal(pack.version, "1.0.1");
  assert.deepEqual(pack.author, { name: "quchenchen", url: "https://github.com/quchenchen/" });
  assert.equal(pack.surface, "canvas.imagePrompt.templates");
  const expected = [["cinematic_light_correction", "sun", "same camera framing"]];
  assert.equal(pack.templates.length, expected.length);
  pack.templates.forEach((item, i) => {
    const [id, icon, phrase] = expected[i];
    assert.deepEqual(Object.keys(item).sort(), ["group", "icon", "id", "name", "prompt", "usage"]);
    assert.equal(item.id, id);
    assert.equal(item.icon, icon);
    assert.equal(item.group, "质感调节");
    assert.ok(item.name.trim() && item.usage.trim());
    assert.ok(item.prompt.includes(phrase), id);
  });
});
