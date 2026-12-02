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

test("saved research ideas become the current idea linked to the next production job", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../creatoros/index.html"), "utf8");
  const saveStart = html.indexOf("async function saveForReview()");
  const saveEnd = html.indexOf("\nfunction copyScript()", saveStart);
  assert.ok(saveStart >= 0 && saveEnd > saveStart, "saveForReview should exist");
  const saveBody = html.slice(saveStart, saveEnd);
  assert.ok(saveBody.includes("currentIdeaId=data.id"));
  assert.ok(saveBody.indexOf("currentIdeaId=data.id") < saveBody.indexOf("creatoros_assets"), "idea id must be set immediately after the idea insert");
  assert.match(html, /idea_id:currentIdeaId/);
});

test("excluded Ghost Editor talking-head workflow is not offered in CreatorOS", () => {
  const html = fs.readFileSync(path.join(__dirname, "../../creatoros/index.html"), "utf8");
  assert.doesNotMatch(html, /Ghost Editor|ghost-editor/i);
});
