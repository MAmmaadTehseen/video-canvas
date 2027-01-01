import assert from "node:assert/strict";
import test from "node:test";
import declaration from "./glb.mjs";

test("GLB 浏览器适配器仅声明约定的版本与预设", () => {
  assert.deepEqual(declaration, {
    api: "geometry.v1",
    kind: "geometry",
    pluginId: "example.glb",
    version: "1.0.1",
    author: { name: "quchenchen", url: "https://github.com/quchenchen/" },
    adapter: "glb.browser.v1",
    runnerVersions: ["1.0.0"],
    presets: ["obj", "fbx", "simplify", "materials", "rig"],
    custom: false,
  });
  assert.deepEqual(JSON.parse(JSON.stringify(declaration)), declaration);
});

test("同一进程内复用声明时不能改写署名、版本或追加预设", () => {
  assert.throws(() => (declaration.author.name = "other"), TypeError);
  assert.throws(() => (declaration.custom = !declaration.custom), TypeError);
  assert.throws(() => declaration.runnerVersions.push("other"), TypeError);
  assert.throws(() => declaration.presets.push("other"), TypeError);
});
