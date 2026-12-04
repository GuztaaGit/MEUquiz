import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("CreatorOS inline application script parses", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const match = html.match(/<script>([\\s\\S]*?)<\\/script>/);
  assert.ok(match, "expected one inline application script");
  assert.doesNotThrow(() => new Function(match[1]), "inline script must be valid JavaScript");
  assert.match(match[1], /window\\.show=v=>/);
});
