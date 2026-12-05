const assert = require("node:assert/strict");

(async () => {
  const { isAllowedCreatorOSOrigin } = await import("../supabase/functions/_shared/creatoros-origin.mjs");
  const configured = ["https://creatoros.example.com", "https://creatoros-git-feature-user.vercel.app"];

  assert.equal(isAllowedCreatorOSOrigin(""), true, "server-to-server requests without Origin remain allowed");
  assert.equal(isAllowedCreatorOSOrigin("http://localhost:3000"), true);
  assert.equal(isAllowedCreatorOSOrigin("http://localhost:5173"), true);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com", configured), true);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros-git-feature-user.vercel.app", configured), true);

  assert.equal(isAllowedCreatorOSOrigin("https://attacker.vercel.app", configured), false,
    "arbitrary Vercel deployments must not receive CORS access");
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com.evil.test", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com/extra", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com?x=1", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://user:pass@creatoros.example.com", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("file://creatoros.example.com", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("not an origin", configured), false);
  assert.equal(isAllowedCreatorOSOrigin("https://creatoros.example.com", []), false,
    "production origins must be explicitly configured");

  console.log("CreatorOS origin allowlist tests: OK");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
