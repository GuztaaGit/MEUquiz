const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("every desktop and mobile navigation target has a real CreatorOS section", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../creatoros/index.html"), "utf8");
  const navViews = [...html.matchAll(/data-view="([^"]+)"/g)].map((match) => match[1]);
  const sectionIds = new Set([...html.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]));
  assert.ok(navViews.length > 0, "navigation should expose at least one view");
  for (const view of new Set(navViews)) {
    assert.ok(sectionIds.has(view), "navigation target has no section: " + view);
  }
});
