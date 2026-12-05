import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedCreatorOSOrigin } from "../supabase/functions/_shared/creatoros-origin.mjs";

const configured = ["https://creatoros.example.com", "https://creatoros-git-feature-user.vercel.app"];

test("allows no-Origin server requests and local development", () => {
  assert.equal(isAllowedCreatorOSOrigin(""), true);
  assert.equal(isAllowedCreatorOSOrigin("http://localhost:3000"), true);
  assert.equal(isAllowedCreatorOSOrigin("http://localhost:5173"), true);
});

test("allows only exact explicitly configured HTTPS browser origins", () => {
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com", configured), true);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros-git-feature-user.vercel.app", configured), true);
  assert.equal(isAllowedCreatorOSOrigin("https://attacker.vercel.app", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com.evil.test", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com", []), false);
});

test("rejects insecure configured non-local origins", () => {
  const insecure = ["http://creatoros.example.com"];
  assert.equal(isAllowedCreatorOSOrigin("http://creatoros.example.com", insecure), false);
  assert.equal(isAllowedCreatorOSOrigin("http://localhost:3000", insecure), true);
});

test("rejects malformed or non-origin URL shapes", () => {
  for (const value of [
    "https://creatoros.example.com/extra",
    "https://creatoros.example.com?x=1",
    "https://user:pass@creatoros.example.com",
    "file://creatoros.example.com",
    "not an origin"
  ]) assert.equal(isAllowedCreatorOSOrigin(value, configured), false, value);
});
