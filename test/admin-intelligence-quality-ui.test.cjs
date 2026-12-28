const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

test("admin analytics discloses recommendation feedback limits and fairness status", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  const script = scripts.at(-1)?.[1];
  assert.ok(script, "admin application script exists");

  const source = ts.createSourceFile(
    "public/admin/index.html.script.js",
    script,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.deepEqual(source.parseDiagnostics, []);
  assert.match(html, /matching-quality-summary/);
  assert.match(html, /matching-fairness-note/);
  assert.match(script, /not a representative accuracy measure/i);
  assert.match(script, /fairnessEvaluation/);
});
