import assert from "node:assert/strict";
import test from "node:test";
import declaration from "./sculta.mjs";

test("Sculta 建模适配器仅声明约定的版本与预设", () => {
  assert.deepEqual(declaration, {
    api: "geometry.v1",
    kind: "geometry",
    pluginId: "example.sculta",
    version: "1.0.1",
    author: { name: "quchenchen", url: "https://github.com/quchenchen/" },
    adapter: "sculta.cli.v1",
    runnerVersions: ["0.4.6"],
    presets: ["room", "doorway", "stairs", "arch", "podium", "counter", "bench", "shelf"],
    custom: true,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(declaration)), declaration);
});

test("同一进程内复用声明时不能改写署名、版本或追加预设", () => {
  assert.throws(() => (declaration.author.name = "other"), TypeError);
  assert.throws(() => (declaration.custom = !declaration.custom), TypeError);
  assert.throws(() => declaration.runnerVersions.push("other"), TypeError);
  assert.throws(() => declaration.presets.push("other"), TypeError);
});
