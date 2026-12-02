# CreatorOS Studio — isolated workspace

This directory is the boundary for CreatorOS work in this repository. Do not place CreatorOS runtime code in the ElectroLearn application root, and do not import from the root application.

## Safety contract

- No production deployment or promotion from this workspace.
- No Supabase migrations, OAuth connection changes, publishing, permission changes, user-data access, or paid provider calls without explicit action-specific authorization.
- Runtime tests must use synthetic fixtures and local/mock adapters.
- Human approval is required before any publish action.
- Prefer MIT/Apache-2.0 dependencies; license/security review is required before adding media or motion libraries.

## Current verified infrastructure snapshot (2026-12-02)

- Supabase project `creatoros-core` (`reqwmxfqxppughbqblly`) reports `ACTIVE_HEALTHY` in `sa-east-1`.
- Edge Functions listed as active: `creatoros-agent`, `creatoros-publish`, `creatoros-video-jobs`, `creatoros-social-oauth`, and `creatoros-openai-healthcheck`; JWT verification is enabled for each.
- Supabase advisor reports leaked-password protection disabled and seven RLS init-plan performance warnings on CreatorOS tables. These are actionable but require dashboard/schema changes; this automation will not change auth settings or apply migrations.
- Vercel account lookup found no project named CreatorOS and deployment context returned no linked projects. No deployment/runtime verification is claimed.
- Repository branches exist for CreatorOS, but the existing branch is rooted in a mixed ElectroLearn repository. This PR adds only this isolated directory; independent repository extraction remains a user-controlled infrastructure action.

## Next runtime milestones

Research & Writer with sourced evidence; secure rate-limited API boundary; idea/brief/script/storyboard; synthetic video job + renderer QA; local transcription/subtitle sync; audio/review/preview/history; human approval gate. Each milestone requires tests and safe runtime evidence before being marked complete.
