const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { spawn } = require("node:child_process");

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

function readRequest(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function waitForReady(baseUrl, child, getOutput) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Renderer exited early: " + getOutput());
    try {
      const response = await fetch(baseUrl + "/health");
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Renderer did not become healthy: " + getOutput());
}

test("renders and stores a synthetic storyboard without paid provider calls", { timeout: 60000 }, async () => {
  const callbacks = [];
  let uploaded = null;
  const mock = http.createServer(async (req, res) => {
    if (req.url === "/callback" && req.method === "POST") {
      const body = JSON.parse((await readRequest(req)).toString("utf8"));
      callbacks.push(body);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === "POST" && req.url.startsWith("/storage/v1/object/sign/")) {
      const objectPath = req.url.slice("/storage/v1/object/sign/".length);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ signedURL: "/object/sign/" + objectPath + "?token=synthetic-test" }));
      return;
    }

    if (req.method === "POST" && req.url.startsWith("/storage/v1/object/")) {
      uploaded = await readRequest(req);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ Key: req.url }));
      return;
    }

    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve, reject) => mock.listen(0, "127.0.0.1", resolve).once("error", reject));
  const mockPort = mock.address().port;
  const rendererPort = await freePort();
  const rendererUrl = "http://127.0.0.1:" + rendererPort;
  const supabaseUrl = "http://127.0.0.1:" + mockPort;
  const secret = "creatoros-renderer-test-secret";
  const rendererDir = path.join(__dirname, "..");
  const child = spawn(process.execPath, ["server.js"], {
    cwd: rendererDir,
    env: {
      ...process.env,
      PORT: String(rendererPort),
      CREATOROS_VIDEO_WORKER_SECRET: secret,
      SUPABASE_URL: supabaseUrl,
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-service-role-key",
      CREATOROS_VIDEO_BUCKET: "creatoros-video",
      OPENAI_API_KEY: ""
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });

  try {
    await waitForReady(rendererUrl, child, () => output);
    const health = await (await fetch(rendererUrl + "/health")).json();
    assert.equal(health.paid_generation, false);

    const jobId = "550e8400-e29b-41d4-a716-446655440000";
    const userId = "550e8400-e29b-41d4-a716-446655440001";
    const response = await fetch(rendererUrl + "/jobs", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + secret
      },
      body: JSON.stringify({
        job_id: jobId,
        user_id: userId,
        prompt: "Synthetic test storyboard",
        duration_seconds: 5,
        aspect_ratio: "9:16",
        script: [
          { narration: "Abertura de teste", visual: "Fundo sintético azul", caption: "ABERTURA" },
          { narration: "Fechamento de teste", visual: "Fundo sintético roxo", caption: "FIM" }
        ],
        callback_url: "http://127.0.0.1:" + mockPort + "/callback"
      })
    });

    const accepted = await response.json();
    assert.equal(response.status, 202, JSON.stringify(accepted));
    assert.equal(accepted.job_id, jobId);
    assert.equal(accepted.accepted, true);

    const deadline = Date.now() + 45000;
    while (Date.now() < deadline && !callbacks.some((item) => item.status === "ready" || item.status === "failed")) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    const finalCallback = callbacks.find((item) => item.status === "ready" || item.status === "failed");
    assert.ok(finalCallback, "renderer did not send a terminal callback: " + output);
    assert.equal(finalCallback.status, "ready", finalCallback.error_message || output);
    assert.ok(callbacks.some((item) => item.status === "quality_check"), "quality-check callback was not sent");
    assert.ok(Buffer.isBuffer(uploaded) && uploaded.length > 1000, "MP4 was not uploaded to the synthetic Storage endpoint");
    assert.equal(finalCallback.render_mode, "storyboard_only");
    assert.equal(finalCallback.quality_report.width, 1080);
    assert.equal(finalCallback.quality_report.height, 1920);
    assert.equal(finalCallback.quality_report.fps, "30/1");
    assert.equal(finalCallback.quality_report.qa, "passed");
    assert.match(finalCallback.preview_url, /storage\/v1\/object\/sign/);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      if (child.exitCode !== null) return resolve();
      child.once("exit", resolve);
      setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 3000);
    });
    await new Promise((resolve) => mock.close(() => resolve()));
  }
});
