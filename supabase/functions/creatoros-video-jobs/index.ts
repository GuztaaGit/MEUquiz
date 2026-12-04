import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import {
  buildVideoTaskRecord,
  isUuid,
  normalizeIdeaId,
  mergeRendererCallbackOutput,
  taskStatusForJob
} from "../_shared/creatoros-video-jobs.mjs";
import { guardRendererCallback } from "../_shared/creatoros-video-callback-guard.mjs";
import { readBoundedJson } from "../_shared/creatoros-bounded-json.mjs";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-creatoros-worker-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" }
  });

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

async function sameSecret(expected: string | undefined, supplied: string | null) {
  if (!expected || !supplied) return false;
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", encoder.encode(expected)), crypto.subtle.digest("SHA-256", encoder.encode(supplied))]);
  const left = new Uint8Array(a), right = new Uint8Array(b);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

async function userFrom(req: Request) {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.replace(/^Bearer\s+/i, "");
  if (!token || token === header) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error ? null : data.user;
}

const workflowGuides: Record<string, string> = {
  standard: "Use o fluxo CreatorOS padrão: roteiro, cenas visuais, narração, legendas e vídeo vertical.",
  long_to_shorts: "Fluxo inspirado em yt-dlp + Whisper + Claude Shorts + FFmpeg Skill: respeite direitos e autorização da mídia; transcreva, identifique trechos autônomos com hook e payoff, proponha cortes precisos, reframing 9:16 e legendas sincronizadas. Se as ferramentas não estiverem instaladas, não finja que executou; retorne uma etapa de preparação.",
  motion_graphics: "Fluxo inspirado em HyperFrames + Motion Skills: composição editável HTML/CSS/JS, tipografia cinética, gráficos e animações com timing explícito, vertical 9:16 e render verificável. Se HyperFrames não estiver disponível, entregue storyboard/markup como preparação.",
  transcription: "Fluxo Whisper: transcrição fiel em português, timestamps, segmentos e legenda SRT/VTT; se Whisper local não estiver disponível, sinalize e não alegue transcrição real.",
  edit_existing: "Fluxo FFmpeg Skill: analisar arquivo, cortes, reframe, captions, mixagem/normalização e exportação; proteger original e verificar arquivo final. Sem mídia anexada, peça upload antes de editar."
};

async function markTask(taskId: string, status: string, output?: Record<string, unknown>) {
  const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (output) patch.output = output;
  const { error } = await admin.from("creatoros_tasks").update(patch).eq("id", taskId);
  return error;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);

  try {
    // Worker callback uses a dedicated secret and only accepts a known job UUID.
    if (url.pathname.endsWith("/worker-callback") && req.method === "POST") {
      const secret = Deno.env.get("CREATOROS_VIDEO_WORKER_SECRET");
      if (!await sameSecret(secret, req.headers.get("x-creatoros-worker-secret"))) {
        return json({ error: "Unauthorized worker" }, 401);
      }

      let callbackBody: Record<string, unknown>;
      try {
        callbackBody = await readBoundedJson(req, 64 * 1024) as Record<string, unknown>;
      } catch {
        return json({ error: "Invalid callback JSON" }, 400);
      }

      const jobId = callbackBody.job_id;
      if (!isUuid(jobId)) return json({ error: "Invalid callback job ID" }, 400);

      const { data: existingJob, error: lookupError } = await admin
        .from("creatoros_video_jobs")
        .select("id,user_id,provider,status")
        .eq("id", jobId)
        .maybeSingle();
      if (lookupError) return json({ error: "Job lookup failed" }, 500);
      if (!existingJob) return json({ error: "Video job not found" }, 404);

      let guarded: Record<string, unknown>;
      try {
        guarded = guardRendererCallback(existingJob, callbackBody);
      } catch {
        return json({ error: "Invalid callback payload or state transition" }, 400);
      }

      // Resolve the linked history row before changing either record. A missing task
      // must not leave the video job updated while history remains stale.
      const { data: linkedTask, error: taskLookupError } = await admin
        .from("creatoros_tasks")
        .select("id,output")
        .contains("output", { video_job_id: jobId })
        .maybeSingle();
      if (taskLookupError) return json({ error: "Task history lookup failed" }, 500);
      if (!linkedTask) return json({ error: "Linked video task not found" }, 404);

      const now = new Date().toISOString();
      const update: Record<string, unknown> = { ...guarded, updated_at: now };
      if (guarded.status === "ready" && typeof guarded.video_path === "string") {
        const bucket = Deno.env.get("CREATOROS_VIDEO_BUCKET") || "creatoros-video";
        const { data: preview, error: previewError } = await admin.storage
          .from(bucket)
          .createSignedUrl(guarded.video_path, 3600);
        if (previewError || !preview?.signedUrl) return json({ error: "Could not create video preview link" }, 500);
        update.preview_url = preview.signedUrl;
      }

      const { data: updatedJob, error: jobError } = await admin
        .from("creatoros_video_jobs")
        .update(update)
        .eq("id", jobId)
        .eq("status", existingJob.status)
        .eq("provider", existingJob.provider)
        .select("id")
        .maybeSingle();
      if (jobError) return json({ error: "Job update failed" }, 500);
      if (!updatedJob) return json({ error: "Job state changed; retry callback" }, 409);

      const { error: taskError } = await admin
        .from("creatoros_tasks")
        .update({
          status: taskStatusForJob(String(guarded.status)),
          output: mergeRendererCallbackOutput(linkedTask.output, guarded),
          updated_at: now
        })
        .eq("id", linkedTask.id);
      if (taskError) return json({ error: "Task history update failed; retry callback" }, 500);

      return json({ ok: true, status: guarded.status });
    }

    const user = await userFrom(req);
    if (!user) return json({ error: "Sign in required" }, 401);

    if (req.method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await req.json();
      } catch {
        return json({ error: "Invalid JSON body" }, 400);
      }

      const basePrompt = String(body.prompt ?? "").trim();
      if (basePrompt.length < 8 || basePrompt.length > 5000) {
        return json({ error: "Prompt must be 8-5000 characters" }, 400);
      }

      const workflow = String(body.workflow ?? "standard");
      if (!workflowGuides[workflow]) return json({ error: "Unknown workflow preset" }, 400);
      const prompt = basePrompt + "\n\n[CREATOROS WORKFLOW: " + workflow + "]\n" + workflowGuides[workflow];

      let ideaId: string | null;
      try {
        ideaId = normalizeIdeaId(body.idea_id);
      } catch {
        return json({ error: "idea_id must be a valid UUID" }, 400);
      }

      // Never let a client attach a job to another user's idea.
      if (ideaId) {
        const { data: ownedIdea, error: ideaError } = await admin
          .from("creatoros_ideas")
          .select("id")
          .eq("id", ideaId)
          .eq("owner_id", user.id)
          .maybeSingle();
        if (ideaError) return json({ error: "Could not validate idea ownership" }, 500);
        if (!ownedIdea) return json({ error: "Idea not found for this account" }, 404);
      }

      const incomingScript = Array.isArray(body.script) ? body.script as Record<string, unknown>[] : null;
      if (incomingScript && (
        incomingScript.length < 2 ||
        incomingScript.length > 12 ||
        incomingScript.some((scene) =>
          !scene ||
          typeof scene.narration !== "string" ||
          !scene.narration.trim() ||
          typeof scene.visual !== "string" ||
          !scene.visual.trim()
        )
      )) {
        return json({ error: "Script must contain 2-12 scenes with narration and visual descriptions" }, 400);
      }

      const script = incomingScript
        ? incomingScript.map((scene) => ({
            scene_number: Number(scene.scene_number || 0),
            seconds: String(scene.seconds || ""),
            narration: String(scene.narration).slice(0, 3000),
            visual: String(scene.visual).slice(0, 3000),
            image_prompt: String(scene.image_prompt || scene.visual).slice(0, 4000),
            motion_prompt: String(scene.motion_prompt || "").slice(0, 3000),
            on_screen_text: String(scene.on_screen_text || "").slice(0, 500),
            editing_notes: String(scene.editing_notes || "").slice(0, 2000),
            caption: String(scene.caption || scene.on_screen_text || scene.narration).slice(0, 500)
          }))
        : null;

      const duration = Number(body.duration_seconds ?? 30);
      if (!Number.isInteger(duration) || duration < 5 || duration > 180) {
        return json({ error: "Duration must be 5-180 seconds" }, 400);
      }

      const requestedTargets = Array.isArray(body.platform_targets)
        ? body.platform_targets.map(String)
        : ["instagram", "tiktok", "youtube"];
      const targets = [...new Set(requestedTargets.filter((target) =>
        ["instagram", "tiktok", "youtube"].includes(target)
      ))];
      if (!targets.length) return json({ error: "Choose at least one supported platform target" }, 400);

      const { data: job, error: jobInsertError } = await admin
        .from("creatoros_video_jobs")
        .insert({
          user_id: user.id,
          prompt,
          platform_targets: targets,
          aspect_ratio: "9:16",
          duration_seconds: duration,
          status: "queued",
          script
        })
        .select("id")
        .single();
      if (jobInsertError || !job) return json({ error: "Could not create video job" }, 500);

      const taskRecord = buildVideoTaskRecord({
        ownerId: user.id,
        ideaId,
        jobId: job.id,
        prompt: basePrompt,
        workflow,
        durationSeconds: duration,
        platformTargets: targets
      });
      const { data: task, error: taskInsertError } = await admin
        .from("creatoros_tasks")
        .insert(taskRecord)
        .select("id")
        .single();

      if (taskInsertError || !task) {
        await admin.from("creatoros_video_jobs").update({
          status: "failed",
          error_message: "Could not register video task history",
          updated_at: new Date().toISOString()
        }).eq("id", job.id);
        return json({ error: "Video job created but task history could not be saved" }, 500);
      }

      const worker = Deno.env.get("CREATOROS_VIDEO_RENDERER_URL");
      const workerSecret = Deno.env.get("CREATOROS_VIDEO_WORKER_SECRET");

      if (!worker || !workerSecret) {
        return json({
          job_id: job.id,
          task_id: task.id,
          status: "queued",
          message: "Job and idea link saved. Configure the isolated renderer URL and worker secret to start rendering."
        }, 202);
      }

      // Mark both records as running before dispatch. The renderer may callback immediately;
      // writing these states afterward could overwrite a fast completed/failed callback.
      const dispatchStartedAt = new Date().toISOString();
      const { error: preDispatchJobError } = await admin.from("creatoros_video_jobs").update({
        status: "planning",
        provider: "external-renderer",
        updated_at: dispatchStartedAt
      }).eq("id", job.id);
      const preDispatchTaskError = await markTask(task.id, "running", {
        ...taskRecord.output,
        dispatching: true
      });
      if (preDispatchJobError || preDispatchTaskError) {
        await admin.from("creatoros_video_jobs").update({
          status: "failed",
          error_message: "Could not mark renderer dispatch state",
          updated_at: new Date().toISOString()
        }).eq("id", job.id);
        await markTask(task.id, "failed");
        return json({ job_id: job.id, task_id: task.id, status: "failed", message: "Could not prepare renderer dispatch" }, 500);
      }

      try {
        const dispatch = await fetch(worker.replace(/\/$/, "") + "/jobs", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + workerSecret
          },
          body: JSON.stringify({
            job_id: job.id,
            user_id: user.id,
            prompt,
            duration_seconds: duration,
            aspect_ratio: "9:16",
            platform_targets: targets,
            script,
            callback_url: Deno.env.get("SUPABASE_URL") + "/functions/v1/creatoros-video-jobs/worker-callback"
          })
        });

        if (!dispatch.ok) {
          await admin.from("creatoros_video_jobs").update({
            status: "failed",
            error_message: "Renderer rejected dispatch",
            updated_at: new Date().toISOString()
          }).eq("id", job.id);
          await markTask(task.id, "failed");
          return json({ job_id: job.id, task_id: task.id, status: "failed", message: "Renderer dispatch failed" }, 502);
        }

        const dispatchResult = await dispatch.json().catch(() => ({}));
        const providerJobId = typeof dispatchResult.job_id === "string" ? dispatchResult.job_id : null;
        if (providerJobId) {
          const { error: providerIdError } = await admin.from("creatoros_video_jobs").update({
            provider_job_id: providerJobId,
            updated_at: new Date().toISOString()
          }).eq("id", job.id);
          if (providerIdError) {
            return json({
              job_id: job.id,
              task_id: task.id,
              status: "planning",
              warning: "Renderer accepted the job, but provider job ID could not be saved."
            }, 202);
          }
        }

        return json({ job_id: job.id, task_id: task.id, status: "planning" }, 202);
      } catch {
        await admin.from("creatoros_video_jobs").update({
          status: "failed",
          error_message: "Renderer unreachable",
          updated_at: new Date().toISOString()
        }).eq("id", job.id);
        await markTask(task.id, "failed");
        return json({ job_id: job.id, task_id: task.id, status: "failed", message: "Renderer unreachable" }, 502);
      }
    }

    if (req.method === "GET") {
      const id = url.searchParams.get("id");
      if (id) {
        const { data, error } = await admin
          .from("creatoros_video_jobs")
          .select("id,status,prompt,platform_targets,aspect_ratio,duration_seconds,script,audio_path,video_path,preview_url,error_message,created_at,updated_at")
          .eq("id", id)
          .eq("user_id", user.id)
          .single();
        if (error) return json({ error: "Job not found" }, 404);
        return json(data);
      }

      const { data, error } = await admin
        .from("creatoros_video_jobs")
        .select("id,status,prompt,platform_targets,duration_seconds,video_path,preview_url,error_message,created_at,updated_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) return json({ error: "Could not list jobs" }, 500);
      return json({ jobs: data });
    }

    return json({ error: "Method not allowed" }, 405);
  } catch {
    return json({ error: "Unexpected pipeline error" }, 500);
  }
});
