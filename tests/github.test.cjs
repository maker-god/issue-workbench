"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { validRepo, keywords, search } = require("../github.js");

const repo = "demo/editor";
const title = "Export CSV fails after a restart";
const issue = (number, text, overrides = {}) => ({
  number, title: text, html_url: `https://github.com/Demo/Editor/issues/${number}`,
  state: "open", ...overrides
});
const results = (items, extra = {}) => Response.json({
  total_count: items.length, incomplete_results: false, items, ...extra
});
const lookup = fetchImpl => search(repo, title, { fetchImpl });

test("classic script can load without a request or Intl.Segmenter", () => {
  const context = { Intl: {}, fetch: () => assert.fail("unexpected request") };
  vm.runInNewContext(fs.readFileSync(require.resolve("../github.js"), "utf8"), context);
  assert.deepEqual([...context.IssueSearch.keywords("导出失败")], ["导出", "失败"]);
});

test("repository and title validation happens before fetch", async () => {
  for (const name of ["a/b", " A-2/.github ", "team/repo_test.js"]) assert.ok(validRepo(name));
  const requests = [];
  const fetchImpl = url => requests.push(url);
  for (const name of ["a", "a/../b", "a/..", "/b", "a/b/c", "a-/b", "-a/b", "a/b is:pr",
    "a/b?x=1", "a/b#test", "a/b%2Ftest", "https://github.com/a/b", "a".repeat(40) + "/b", null]) {
    assert.equal(validRepo(name), false);
    await assert.rejects(search(name, title, { fetchImpl }), { code: "invalid" });
  }
  for (const text of ["", "  ", "?!", null]) {
    await assert.rejects(search(repo, text, { fetchImpl }), { code: "invalid" });
  }
  assert.equal(requests.length, 0);
});

test("keywords are bounded and handle Chinese, English and punctuation", () => {
  assert.deepEqual(keywords("[Bug] Cannot export CSV on macOS"), ["export", "csv"]);
  assert.deepEqual(keywords("导出 CSV 文件失败"), ["导出", "csv"]);
  assert.deepEqual(keywords("save SAVE save file"), ["save", "file"]);
  assert.deepEqual(keywords("x".repeat(150)), []);
  assert.ok(keywords("x").length);
  for (const word of keywords('OR is:pr "repo:another/project"')) {
    assert.match(word, /^[\p{L}\p{N}\p{M}]+$/u);
  }
});

test("only repository and selected words are sent in one unauthenticated GET", async () => {
  const requests = [];
  const reply = await lookup((url, options) => {
    requests.push({ url, options });
    return results([]);
  });
  assert.deepEqual(reply, { items: [], total: 0, incomplete: false });
  assert.equal(requests.length, 1);
  const { url, options } = requests[0];
  const endpoint = new URL(url);
  assert.equal(endpoint.origin + endpoint.pathname, "https://api.github.com/search/issues");
  assert.deepEqual([...endpoint.searchParams], [
    ["q", 'repo:demo/editor is:issue in:title "export" "csv"'], ["per_page", "30"]
  ]);
  assert.equal(options.method, "GET");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.equal(options.body, undefined);
  assert.deepEqual(options.headers, { Accept: "application/vnd.github+json" });
});

test("Dice scores ignore case and punctuation, preserve ties and support Chinese", async () => {
  const reply = await search(repo, "导出异常", {
    fetchImpl: () => results([
      issue(7, "导出成功"), issue(2, "导出异常！", { state: "closed" }), issue(1, "导出 失败")
    ])
  });
  assert.deepEqual(reply.items.map(i => [i.number, i.score, i.state]), [
    [2, 100, "closed"], [7, 33, "open"], [1, 33, "open"]
  ]);
  assert.equal(reply.items[0].url, "https://github.com/demo/editor/issues/2");
  const uppercase = await lookup(() => results([issue(5, title.toUpperCase())]));
  assert.equal(uppercase.items[0].score, 100);
});

test("ranks the first 30 results, returns 8 at most, and records partial responses", async () => {
  const items = Array.from({ length: 30 }, (_, i) => issue(i + 1, "Export CSV"));
  items[29].title = title;
  const reply = await lookup(() => results(items, { total_count: 43, incomplete_results: true }));
  assert.deepEqual(reply.items.map(i => i.number), [30, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(reply.total, 43);
  assert.equal(reply.incomplete, true);
});

test("rejects untrusted links, invalid rows, duplicates and pull requests", async () => {
  const reply = await lookup(() => results([
    issue(1, title, { html_url: "javascript:void(0)" }),
    issue(2, title, { html_url: "https://github.com/another/project/issues/2" }),
    issue(3, title, { html_url: "https://github.com/demo/editor/issues/7" }),
    issue(4, title, { pull_request: {} }), issue(5, title, { state: "unknown" }),
    issue(6, title), issue(6, title), null
  ]));
  assert.deepEqual(reply.items.map(i => i.number), [6]);
  assert.equal(reply.incomplete, true);
});

test("reports primary and secondary rate limits with optional retry times", async () => {
  const reset = Math.floor(Date.now() / 1000) + 600;
  await assert.rejects(lookup(() => new Response("", { status: 403, headers: {
    "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(reset)
  } })), { code: "rate", retryAt: reset * 1000 });
  await assert.rejects(lookup(() => Response.json({ message: "Secondary rate limit" },
    { status: 403 })), { code: "rate" });
  const start = Date.now();
  await assert.rejects(lookup(() => new Response("", { status: 429, headers: {
    "Retry-After": "60"
  } })), e => e.code === "rate" && e.retryAt >= start + 60_000);
  await assert.rejects(lookup(() => new Response("", { status: 429 })), { code: "rate" });
});

test("distinguishes inaccessible repos, API errors, network failures and cancellation", async () => {
  for (const status of [404, 422]) {
    await assert.rejects(lookup(() => new Response("", { status })), { code: "missing" });
  }
  for (const response of [new Response("", { status: 503 }), new Response("!"), Response.json({})]) {
    await assert.rejects(lookup(() => response), { code: "api" });
  }
  await assert.rejects(lookup(() => { throw new TypeError("offline"); }), { code: "network" });
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(search(repo, title, {
    signal: controller.signal, fetchImpl: () => assert.fail("unexpected request")
  }), { name: "AbortError" });
});
