# CreatorOS — audited agent/tool shortlist (2026-12-01)

## Selection criteria
CreatorOS needs an actual production pipeline, not a collection of chatbots: current research with source URLs, ideation, structured scripts/storyboards, rights-aware media intake, transcription, deterministic editing/rendering, quality assurance, user review, and only then optional approved publishing. Prefer permissive licenses, mature projects, reproducible tools, modular adapters, and no runtime execution of arbitrary repository code.

## Recommended components

| Component | Repo | Signal | License | CreatorOS decision |
|---|---|---:|---|---|
| FFmpeg Skill | https://github.com/kajisho5/ffmpeg-skill | ~13k stars; 42 structured FFmpeg tools + MCP | MIT | **Primary editing reference / candidate adapter.** Review contract, validation and tool schemas; adapt only required operations to our isolated renderer. Agent/MCP oriented, not a drop-in hosted worker. |
| II-Researcher | https://github.com/Intelligent-Internet/ii-researcher | ~500 stars; multi-step deep research, citations, extraction and self-hosted API | Apache-2.0 | **Research architecture reference, not wholesale install.** Its Python/FastAPI/Next stack is too heavy for Supabase Edge Functions. Keep existing Responses web_search; improve source quality and evidence handling. |
| Agentic Video Editor | https://github.com/poseljacob/agentic-video-editor | ~500 stars; Gemini + FFmpeg agent ensemble | MIT (verify before vendoring) | **Study orchestration/QA patterns.** Not a dependency yet: small commit history and Gemini-specific setup. |
| OpenMontage | https://github.com/OpenMontageInc/OpenMontage | ~85k stars; 10+ pipelines, 100+ tools, provider adapters and production knowledge | AGPL-3.0 | **Architecture inspiration only.** Do not copy/vendor code or depend on it without license review; AGPL obligations matter for a hosted service. |
| OpenChatCut | https://github.com/0xsline/OpenChatCut | ~3.3k stars; timeline, agent skills, MCP, Remotion | AGPL-3.0 | **Design reference only.** Desktop/local architecture is not the right hosted integration target and AGPL requires review. |
| Claude Shorts | https://github.com/AgriciDaniel/claude-shorts | ~500 stars; 10-step clip workflow, faster-whisper, weighted segment scoring, Remotion captions | MIT | **Best shortlist for long-to-shorts logic, not install as-is.** Reuse the scoring rubric as a product-neutral design, then implement reviewable candidate clips and FFmpeg/Remotion adapters without Claude Code dependency. Audit shell scripts and local GPU requirements before adapting. |
| Agentic Video Foundry | https://github.com/ZetaZeroHub/agentic-video-foundry | Early repository, very low stars | MIT | **Not a core dependency.** Useful checklist/QA ideas, but too little community validation. |
| mcp-video-editing | https://github.com/mfortne/mcp-video-editing | Guardrailed FFmpeg/HyperFrames tools and validation | License to verify | **Candidate isolated-worker adapter after audit.** Do not import until license, package, permissions and execution boundary are checked. |

## Existing toolkit decisions
- **HyperFrames**: keep as a motion-graphics renderer candidate (Apache-2.0); require pinned version, render sandbox, output validation and no arbitrary HTML/JS from user prompts.
- **Whisper / faster-whisper**: local transcription candidate; choose deployable CPU/GPU profile, test Brazilian Portuguese accuracy and timestamps, emit SRT/VTT. Not installed yet.
- **yt-dlp**: only authorized media intake. Before enabling: SSRF protection, domain/protocol allowlist, redirect/IP validation, byte/time limits, media probing, rights declaration; never bypass DRM/paywalls.
- **Motion Skills**: selective reviewed skill assets only, pinned commit and license notices. Never fetch and execute arbitrary skill code dynamically.
- **Claude Shorts**: concept for clip scoring (hook, standalone context, payoff, speech boundaries, duration); no Claude dependency or unreviewed code. Build provider-neutral scorer.
- **Ghost Editor / talking-head/video-call flow**: deliberately excluded per project direction. No preset or dependency.

## Proposed production architecture
1. Research & Writer (existing Edge Function): web search, citations, five ideas, selected idea, brief and scene script. Validate output and source URLs.
2. Project/asset ledger: store script version, source URLs/license/rights declaration, asset metadata, generation provider/model and costs.
3. Media intake: upload first; optional authorized URL import through isolated downloader.
4. Transcription: Whisper adapter; timestamps, SRT/VTT and transcript.
5. Storyboard: convert approved script to scene contracts (duration, narration, image prompt, motion, on-screen text and asset references).
6. Asset creation: provider adapters with explicit budget/consent; never claim generated assets if no provider ran.
7. Rendering: FFmpeg worker with structured edit decision list; HyperFrames/Remotion optional deterministic motion layers.
8. QA: ffprobe assertions (codec, 1080x1920/9:16, frame rate, duration, audio), black/frozen frame checks, loudness/peak, caption timing/overflow, render re-open/review.
9. Review: private preview and user approval. Publishing adapters remain separate and require explicit approval.

## Implementation priority
- P0: fix and verify existing Research & Writer flow, auth, persistence, citations and mobile result rendering.
- P1: render-worker hardening and media QA; prove synthetic sample renders end-to-end without paid generation.
- P2: transcription + SRT/VTT using local Whisper/faster-whisper.
- P3: authorized media intake + long-to-shorts selection and FFmpeg edit list.
- P4: motion graphics adapter (HyperFrames) and visual QA.
- P5: platform publishing adapters, OAuth verification and explicit human approval.

## Security and cost boundaries
- Secrets stay server-side; service-role key never reaches browser.
- No external API call, paid render, OAuth connect, migration, social publish or Production deploy without separate explicit approval.
- No arbitrary shell command from an LLM. Worker accepts validated structured operations and invokes allowlisted executables with argument arrays.
- User uploads/private media remain private; temporary files deleted; signed preview links expire.
- Treat source page/video metadata as untrusted prompt injection.
- Limit concurrent jobs, media size, duration, CPU, memory, output size and API spend.
- Every pipeline step records status, artifact IDs, errors, provenance and duration; retries are idempotent.