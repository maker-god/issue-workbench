// Stateless transport for non-streaming, OpenAI-compatible Chat Completions.
(() => {
  "use strict";

  function endpoint(input) {
    const raw = typeof input === "string" ? input.trim() : "";
    const invalid = () => Object.assign(new Error("endpoint"), { code: "endpoint" });
    const authority = /^https?:\/\/([^/]+)/i.exec(raw)?.[1];
    // URL accepts some ambiguous spellings, including backslashes, empty
    // credentials, empty queries and alternate numeric forms of loopback.
    if (!authority || /@|:$/.test(authority) || /[\s\x00-\x1f\x7f\\?#]/.test(raw) ||
        /%(?![a-f\d]{2})/i.test(raw)) throw invalid();
    let url;
    try {
      url = new URL(raw);
    } catch {
      throw invalid();
    }
    if (url.username || url.password || !url.hostname || /^\.|\.\./.test(url.hostname)) throw invalid();
    if (url.protocol !== "https:" &&
        !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority)) throw invalid();
    return url.href;
  }

  function readContent(data, key) {
    const value = data?.choices?.[0]?.message?.content;
    if (data?.error || !Array.isArray(data?.choices) || typeof value !== "string" || !value.trim()) {
      return { code: "response" };
    }
    // Redact before truncating so the boundary cannot expose part of a key.
    let text = key ? value.replaceAll(key, "•••") : value;
    if (text.length > 4000) text = text.slice(0, 3999).replace(/[\ud800-\udbff]$/, "") + "…";
    return { text };
  }

  async function post(job, { url, key, fetchImpl }, signal) {
    const headers = { "Content-Type": "application/json" };
    if (key) headers.Authorization = "Bearer " + key;
    let response;
    try {
      response = await fetchImpl(url, {
        method: "POST", headers, signal, mode: "cors",
        referrerPolicy: "no-referrer", credentials: "omit", cache: "no-store", redirect: "error",
        body: JSON.stringify({ model: job.model, messages: job.messages })
      });
    } catch {
      return { code: "network" };
    }
    // Never forward error bodies, headers, exceptions or other response fields.
    if (!response?.ok) {
      if (response?.status === 401 || response?.status === 403) return { code: "auth" };
      if (response?.status === 429) return { code: "rate" };
      return { code: "service" };
    }
    try {
      return readContent(await response.json(), key);
    } catch {
      return { code: "response" };
    }
  }

  async function request(job, options) {
    const { signal, timeoutMs, key } = options;
    if (signal?.aborted) return { code: "cancelled" };
    if (/[\x00-\x1f\x7f]/.test(key)) return { code: "auth" };
    const controller = new AbortController();
    const cancel = () => controller.abort("cancelled");
    const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);
    signal?.addEventListener("abort", cancel, { once: true });
    // Also settle if a transport ignores abort while reading a response.
    const stopped = new Promise(resolve => {
      controller.signal.addEventListener("abort", () => {
        resolve({ code: controller.signal.reason });
      }, { once: true });
    });
    try {
      return await Promise.race([stopped, post(job, options, controller.signal)]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }

  async function run(jobs, { url, key, signal, onResult, fetchImpl = globalThis.fetch, timeoutMs = 45000 }) {
    const options = { url: endpoint(url), key: key?.trim() || "", signal, fetchImpl, timeoutMs };
    await Promise.all(jobs.map(async job => {
      const result = await request(job, options);
      onResult(job.role, result);
    }));
  }

  const api = Object.freeze({ endpoint, run });
  globalThis.IssueModels = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
