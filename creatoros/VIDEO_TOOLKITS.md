# CreatorOS — Open-source video toolkits

Repository references discovered and surfaced in the CreatorOS Production UI:

| Toolkit | Repository | Intended role | Integration status |
|---|---|---|---|
| HyperFrames | https://github.com/heygen-com/hyperframes | HTML/CSS/JS compositions and deterministic MP4 rendering | UI reference + workflow preset; renderer adapter not installed |
| FFmpeg Skill | https://github.com/kajisho5/ffmpeg-skill | Local edit operations, captions, reframing, audio and delivery checks | UI reference + workflow preset; worker integration pending |
| Whisper | https://github.com/openai/whisper | Transcription and timestamped captions | UI reference + workflow preset; worker integration pending |
| yt-dlp | https://github.com/yt-dlp/yt-dlp | Authorized URL ingest | UI reference; ingest endpoint pending |
| Claude Shorts | https://github.com/AgriciDaniel/claude-shorts | Long-form clip discovery, scoring and short-form exports | UI reference + preset; dependency/compatibility review pending |
| Ghost Editor | https://github.com/kurbaitaev/ghost-editor | Talking-head cleanup, retakes, captions and motion | UI reference + preset; platform/dependency review pending |
| Motion Skills | https://github.com/iart-ai/motion-skills | Motion graphics, kinetic typography, explainers and social visuals | UI reference + preset; skill extraction/adapter pending |

## What was added
- Production page now lists all seven repositories with short descriptions and direct GitHub links.
- The job form includes workflow presets: standard, long-to-shorts, talking-head, motion graphics, transcription and editing existing media.
- The frontend sends the selected workflow identifier to the video-job Edge Function.
- The Edge Function validates the preset and appends a workflow-specific production contract to the job prompt, so the renderer receives the selected mode.
- The UI explicitly warns that toolkit execution is not yet installed in the worker. It does not claim to download, transcribe, edit, or render using these projects until actual adapters are configured.

## Next implementation sequence
1. Add URL/file ingest to the isolated renderer with SSRF protections, allowlisted protocols, size/duration limits, and rights/authorization notice.
2. Add Whisper or faster-whisper transcription adapter; emit transcript segments with timestamps and SRT/VTT.
3. Add clip selection/scoring and render a selected clip using FFmpeg; never auto-download unauthorized content.
4. Integrate HyperFrames for HTML motion compositions and use FFmpeg for final mux/delivery verification.
5. Add talking-head workflow after reviewing Ghost Editor's dependencies, OS constraints, license, and safe media handling.
6. Add Motion Skills selectively: import only reviewed, pinned skill assets rather than fetching arbitrary repository scripts at runtime.
7. Create tests for each adapter using synthetic/sample media; run no paid generation or social publication without explicit user approval.

## Security and licensing
- Do not execute arbitrary code fetched from GitHub at runtime.
- Pin dependency versions/commits and review each repository's license before vendoring or redistribution.
- Keep media private by default, use short-lived signed previews, and delete temporary files under a defined retention policy.
- Use only source media the user owns or is authorized to process.
- Keep downloads, transcription, render, paid API calls, and publication behind explicit controls and resource limits.
