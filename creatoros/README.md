# CreatorOS Studio — isolated workspace

This directory is the boundary for CreatorOS work. Do not place CreatorOS runtime code in the ElectroLearn application root, and do not import from the root application.

## Safety contract

- No production deployment or promotion from this workspace.
- No Supabase migrations, OAuth connection changes, publishing, permission changes, user-data access, or paid provider calls without explicit action-specific authorization.
- Runtime tests use synthetic fixtures and local/mock adapters.
- Human approval is required before any publish action.
- Prefer MIT/Apache-2.0 dependencies; license/security review is required before adding media or motion libraries.

## Integration snapshot — 2026-12-02

- Supabase \`creatoros-core\` (\`reqwmxfqxppughbqblly\`) reports \`ACTIVE_HEALTHY\` in \`sa-east-1\`.
- Five deployed CreatorOS Edge Functions are ACTIVE with JWT verification enabled; this confirms deployment metadata only, not end-to-end behavior.
- PR #42 contains Research & Writer citation validation and a synthetic FFmpeg renderer E2E. Its latest integration and renderer checks passed on \`39dd0162ac350824c436c74e87ba6fea5f841b19\`.
- This follow-up branch layers the guard and evidence tests onto the PR #42 integration branch so the video pipeline and evidence helper can be reviewed together.
- Vercel's GitHub bot reported a CreatorOS Preview as Ready: https://creatoros-git-creatoros-isolation-gu-15b5c6-guztaagits-projects.vercel.app. Vercel management API access remains inconsistent; this is a Preview, not production, and its live browser/runtime behavior has not been independently verified here.

## Evidence helper

- Citation URL normalization permits public HTTPS named domains only; rejects credentials, local/single-label hosts, IP literals, and unsafe schemes.
- Deduplicates and bounds source count, titles, and excerpts; assigns stable citation IDs.
- Brief factual basis and script beats refer to source IDs; draft remains \`draft_requires_human_review\`.
- Idea evidence scoring counts only normalized evidence, so malformed source objects cannot inflate the score.

## Verification boundary

\`npm test\` runs dependency-free unit and isolation tests. It does not prove real web retrieval, authenticated quota enforcement, Supabase runtime, video rendering on the deployed worker, or publishing. Real provider calls and production-side actions remain blocked until separately authorized.
