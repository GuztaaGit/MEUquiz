# CreatorOS Research & Writer

The `creatoros-agent` Supabase Edge Function performs authenticated research using the OpenAI Responses API with web search, returns five video ideas, a brief, and a scene-by-scene vertical script, and stores the run in `creatoros_tasks` and `creatoros_agent_runs`.

## Required secret

In the Supabase project `creatoros-core`, open **Edge Functions → Secrets** and add `OPENAI_API_KEY` with your OpenAI API key. Keep it server-side; do not add it to the HTML or Git repository. Optional: `CREATOROS_MODEL` (defaults to `gpt-5-mini`). The agent limits each account to 3 research runs per 10 minutes.

## Endpoint

`POST https://reqwmxfqxppughbqblly.supabase.co/functions/v1/creatoros-agent`

Requires a signed-in Supabase user JWT (`Authorization: Bearer ...`). The deployed function requires JWT verification. The UI calls it through `supabase.functions.invoke`.

## Request body

`{ "prompt": "...", "niche": "...", "platform": "...", "tone": "...", "duration": "..." }`

No publication or scheduling is performed by this agent. Outputs are saved only when the user chooses to put the script into the review pipeline.
