import test from "node:test";
import assert from "node:assert/strict";
import { readBoundedJson } from "./creatoros-bounded-json.mjs";

function requestFromBytes(bytes, headers = {}) {
  return new Request("http://localhost/callback", {
    method: "POST",
    headers,
    body: bytes
  });
}

function requestWithDeclaredLength(bytes, declaredLength) {
  return {
    headers: new Headers({ "content-length": String(declaredLength) }),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      }
    })
  };
}

test("reads bounded JSON with valid declared length and rejects invalid object shapes", async () => {
  const bytes = Buffer.from('{"job_id":"x"}');
  assert.deepEqual(
    await readBoundedJson(requestFromBytes(bytes, { "content-length": String(bytes.byteLength) })),
    { job_id: "x" }
  );
  await assert.rejects(readBoundedJson(requestFromBytes(Buffer.from("[]"))), /must be an object/);
  await assert.rejects(readBoundedJson(requestFromBytes(Buffer.from("null"))), /must be an object/);
});

test("rejects oversized declared and streamed bodies", async () => {
  await assert.rejects(
    readBoundedJson(requestWithDeclaredLength(Buffer.from("{}"), 5000), 100),
    /exceeds limit/
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(60));
      controller.enqueue(new Uint8Array(60));
      controller.close();
    }
  });
  const request = new Request("http://localhost/callback", { method: "POST", body: stream, duplex: "half" });
  await assert.rejects(readBoundedJson(request, 100), /exceeds limit/);
});

test("rejects declared length that is shorter or longer than received bytes", async () => {
  const bytes = Buffer.from('{"job_id":"x"}');
  await assert.rejects(
    readBoundedJson(requestWithDeclaredLength(bytes, bytes.byteLength - 1)),
    /does not match/
  );
  await assert.rejects(
    readBoundedJson(requestWithDeclaredLength(bytes, bytes.byteLength + 1)),
    /does not match/
  );
});

test("rejects malformed UTF-8, invalid content length and missing body", async () => {
  await assert.rejects(readBoundedJson(requestFromBytes(new Uint8Array([0xff, 0xfe]))), /UTF-8/);
  await assert.rejects(
    readBoundedJson({
      headers: new Headers({ "content-length": "2x" }),
      body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([123, 125])); c.close(); } })
    }),
    /Content-Length/
  );
  await assert.rejects(readBoundedJson(new Request("http://localhost/callback", { method: "POST" })), /Missing JSON body/);
});

test("cancels an oversized stream and rejects invalid byte limits", async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(101));
    },
    cancel() {
      cancelled = true;
    }
  });
  const request = { headers: new Headers(), body: stream };
  await assert.rejects(readBoundedJson(request, 100), /exceeds limit/);
  assert.equal(cancelled, true);

  await assert.rejects(readBoundedJson(requestFromBytes(Buffer.from("{}")), 0), /Invalid bounded JSON input/);
  await assert.rejects(readBoundedJson(requestFromBytes(Buffer.from("{}")), 1.5), /Invalid bounded JSON input/);
});

test("cancels a stalled body when the absolute read deadline expires", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    pull() {
      return new Promise(() => {});
    },
    cancel() {
      cancelled = true;
    }
  });
  const request = { headers: new Headers(), body };
  await assert.rejects(
    readBoundedJson(request, 100, 20),
    /read deadline exceeded/
  );
  assert.equal(cancelled, true);
});
