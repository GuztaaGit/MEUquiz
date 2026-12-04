export async function readBoundedJson(request, maxBytes = 64 * 1024, timeoutMs = 10_000) {
  if (!request || !Number.isSafeInteger(maxBytes) || maxBytes < 1 ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new TypeError("Invalid bounded JSON input");
  }
  const body = request.body;
  if (!body) throw new TypeError("Missing JSON body");

  const declared = request.headers.get("content-length");
  let declaredLength = null;
  if (declared !== null) {
    if (!/^\\d+$/.test(declared)) throw new TypeError("Invalid Content-Length");
    declaredLength = Number(declared);
    if (!Number.isSafeInteger(declaredLength) || declaredLength > maxBytes) {
      throw new RangeError("JSON body exceeds limit");
    }
  }

  const reader = body.getReader();
  const chunks = [];
  let total = 0;
  let timeoutId;
  let timedOut = false;
  const deadline = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      reject(new RangeError("JSON body read deadline exceeded"));
    }, timeoutMs);
  });
  try {
    while (true) {
      const { value, done } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      if (!(value instanceof Uint8Array)) throw new TypeError("Invalid request body chunk");
      total += value.byteLength;
      if (total > maxBytes) {
        void reader.cancel("JSON body exceeds limit").catch(() => {});
        throw new RangeError("JSON body exceeds limit");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (timedOut) void reader.cancel("JSON body read deadline exceeded").catch(() => {});
    throw error;
  } finally {
    clearTimeout(timeoutId);
    try { reader.releaseLock(); } catch { /* A cancelled pending read may still be settling. */ }
  }

  if (declaredLength !== null && declaredLength !== total) {
    throw new TypeError("Content-Length does not match received body");
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new TypeError("JSON body is not valid UTF-8");
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new TypeError("Invalid JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new TypeError("JSON body must be an object");
  }
  return parsed;
}
