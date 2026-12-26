"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { endpoint, run } = require("../models.js");

const url = "https://models.invalid/v1/chat/completions";
const key = "demo.key";
const jobs = ["duplicate", "completeness", "privacy"].map((role, i) => ({
  role, model: "example-" + i, messages: [
    { role: "system", content: "Review " + i },
    { role: "user", content: "Draft " + i }
  ]
}));
const reply = content => Response.json({ choices: [{ message: { content } }] });

async function one(fetchImpl, options = {}) {
  const results = [];
  await run([jobs[0]], {
    url, fetchImpl, ...options, onResult: (role, result) => results.push(result)
  });
  assert.equal(results.length, 1);
  return results[0];
}

test("normalizes complete endpoints without appending a path", () => {
  assert.equal(endpoint(" HTTPS://Models.Invalid:443/v1/chat/completions "), url);
  assert.equal(endpoint("https://models.invalid/custom/v2"), "https://models.invalid/custom/v2");
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    const local = "http://" + host + ":8000/v1/chat/completions";
    assert.equal(endpoint(local), local);
  }
});

test("invalid or insecure endpoints fail before any request, without echoing input", async () => {
  for (const input of ["", " ", undefined, "//models.invalid/v1", "ftp://models.invalid/",
    "http://models.invalid/", "http://localhost.invalid/", "http://127.1/", "http://[::2]/",
    "https:models.invalid", "https:///models.invalid", "https://@models.invalid",
    "https://user:demo@models.invalid/", "https://models.invalid:70000/",
    "https://models.invalid/a b", "https://models.invalid/%zx", "https://bad\\host/",
    url + "?", url + "#", url + "?k=demo", url + "#section"]) {
    assert.throws(() => endpoint(input), { code: "endpoint", message: "endpoint" });
  }
  let called = false;
  await assert.rejects(run(jobs, {
    url: url + "?k=demo", fetchImpl: () => { called = true; }, onResult: () => { called = true; }
  }), { code: "endpoint" });
  assert.equal(called, false);
});

test("three independent POSTs start together and return in completion order", async () => {
  const pending = [], results = [];
  const done = run(jobs, {
    url, key, timeoutMs: 1500,
    fetchImpl: (target, options) => new Promise(resolve => pending.push({ target, options, resolve })),
    onResult: (role, result) => results.push([role, result])
  });
  assert.equal(pending.length, 3);
  assert.equal(new Set(pending.map(p => p.options.signal)).size, 3);
  for (const [i, { target, options }] of pending.entries()) {
    assert.equal(target, url);
    assert.equal(options.method, "POST");
    assert.deepEqual(options.headers, { "Content-Type": "application/json", Authorization: "Bearer " + key });
    assert.equal(options.body, JSON.stringify({ model: jobs[i].model, messages: jobs[i].messages }));
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.equal(options.mode, "cors");
  }
  pending[1].resolve(reply("second"));
  await nextTurn();
  assert.deepEqual(results, [["completeness", { text: "second" }]]);
  pending[0].resolve(new Response("private error " + key, { status: 401 }));
  await nextTurn();
  pending[2].resolve(reply("third"));
  assert.equal(await done, undefined);
  assert.deepEqual(results, [
    ["completeness", { text: "second" }], ["duplicate", { code: "auth" }], ["privacy", { text: "third" }]
  ]);
});

test("an empty key omits Authorization and results expose only first-choice text", async () => {
  for (const empty of ["  ", "", null, undefined]) {
    let sent;
    const result = await one((target, options) => {
      sent = options.headers;
      return Response.json({
        choices: [{ message: { content: "first", extra: "omit" } }, { message: { content: "ignored" } }],
        usage: { extra: "omit" }
      });
    }, { key: empty });
    assert.deepEqual(sent, { "Content-Type": "application/json" });
    assert.deepEqual(result, { text: "first" });
  }
});

test("redacts every key echo before truncation and preserves Unicode boundaries", async () => {
  const echoed = await one(() => reply(key + " + " + key), { key });
  assert.deepEqual(echoed, { text: "••• + •••" });
  const long = await one(() => reply("a".repeat(3995) + key + " rest"), { key });
  assert.ok(long.text.length <= 4000 && long.text.endsWith("…") && !long.text.includes("demo"));
  const emoji = await one(() => reply("a".repeat(3998) + "📝 end"));
  assert.equal(emoji.text, "a".repeat(3998) + "…");
});

test("HTTP errors, CORS failures and malformed responses yield only fixed error codes", async () => {
  for (const [status, code] of [[401, "auth"], [403, "auth"], [429, "rate"], [400, "service"], [503, "service"]]) {
    assert.deepEqual(await one(() => new Response("error " + key, { status })), { code });
  }
  const denied = await one(() => { throw new TypeError("CORS " + key); });
  assert.deepEqual(denied, { code: "network" });
  for (const response of [new Response("invalid " + key), Response.json({ error: key }),
    Response.json({ choices: [] }), reply([]), reply("  "), reply(null)]) {
    assert.deepEqual(await one(() => response), { code: "response" });
  }
});

test("pre-cancelled runs issue no POSTs", async () => {
  const controller = new AbortController();
  controller.abort("private reason");
  let count = 0;
  const result = await one(() => { count++; }, { signal: controller.signal });
  assert.equal(count, 0);
  assert.deepEqual(result, { code: "cancelled" });
});

test("cancelling unfinished roles preserves completed results and ignores late replies", async () => {
  const controller = new AbortController();
  const results = [], signals = [], replies = [];
  await run(jobs, {
    url, signal: controller.signal, timeoutMs: 1500,
    fetchImpl: (target, { signal }) => {
      signals.push(signal);
      if (signals.length === 1) return reply("ready");
      return new Promise(resolve => replies.push(resolve));
    },
    onResult: (role, result) => {
      results.push([role, result]);
      if (role === "duplicate") controller.abort("private reason");
    }
  });
  assert.deepEqual(signals.map(signal => signal.aborted), [false, true, true]);
  for (const resolve of replies) resolve(reply("late"));
  await nextTurn();
  assert.deepEqual(results, [
    ["duplicate", { text: "ready" }], ["completeness", { code: "cancelled" }], ["privacy", { code: "cancelled" }]
  ]);
});

test("timeouts abort both a stalled request and a stalled body without changing a success", async () => {
  const signals = [], results = {};
  const stall = () => new Promise(() => {});
  await run(jobs, {
    url, timeoutMs: 15,
    fetchImpl: (target, { signal }) => {
      signals.push(signal);
      if (signals.length === 1) return reply("done");
      if (signals.length === 2) return { ok: true, json: stall };
      return stall();
    },
    onResult: (role, result) => { results[role] = result; }
  });
  assert.deepEqual(signals.map(signal => signal.aborted), [false, true, true]);
  assert.deepEqual(results, {
    duplicate: { text: "done" }, completeness: { code: "timeout" }, privacy: { code: "timeout" }
  });
});
