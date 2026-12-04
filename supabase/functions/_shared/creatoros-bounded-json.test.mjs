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
    readBoundedJson(requestFromBytes(Buffer.from("{}"), { "content-length": "5000" }), 100),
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
    readBoundedJson(requestFromBytes(bytes, { "content-length": String(bytes.byteLength - 1) })),
    /does not match/
  );
  await assert.rejects(
    readBoundedJson(requestFromBytes(bytes, { "content-length": String(bytes.byteLength + 1) })),
    /does not match/
  );
});

test("rejects malformed UTF-8, invalid content length and missing body", async () => {
  await assert.rejects(readBoundedJson(requestFromBytes(new Uint8Array([0xff, 0xfe]))), /UTF-8/);
  await assert.rejects(readBoundedJson(requestFromBytes(Buffer.from("{}"), { "content-length": "2x" })), /Content-Length/);
  await assert.rejects(readBoundedJson(new Request("http://localhost/callback", { method: "POST" })), /Missing JSON body/);
});
