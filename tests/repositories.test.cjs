"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { languages, search, list, read } = require("../repositories.js");

const repo = "Sample/Editor";
const directory = ".github/ISSUE_TEMPLATE";
const base = "https://api.github.com/repos/" + repo + "/contents/" + directory;
const listing = name => ({ path: directory + "/" + name, name, type: "file" });
const doc = (name, content, overrides = {}) => ({
  ...listing(name), encoding: "base64", content: Buffer.from(content).toString("base64"),
  size: Buffer.byteLength(content), ...overrides
});
const file = "01-故障 报告.yml";
const results = (items, extra = {}) => Response.json({
  total_count: items.length, items, ...extra
});
const readWith = data => read(repo, file, { fetchImpl: () => Response.json(data) });

function assertAnonymous(options) {
  assert.equal(options.method, "GET");
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.equal(options.body, undefined);
  assert.deepEqual(options.headers, { Accept: "application/vnd.github+json" });
}

test("classic scripts make no requests when loaded", () => {
  const context = { fetch: () => assert.fail("unexpected fetch") };
  for (const script of ["github.js", "repositories.js"]) {
    vm.runInNewContext(fs.readFileSync(require.resolve("../" + script), "utf8"), context);
  }
  assert.equal(typeof context.PublicRepos.search, "function");
  assert.equal(typeof context.PublicRepos.list, "function");
  assert.equal(typeof context.PublicRepos.read, "function");
});

test("repository queries use only quoted terms and selected public filters in one GET", async () => {
  const calls = [];
  const fetchImpl = (url, options) => {
    assertAnonymous(options);
    calls.push(new URL(url));
    return results([]);
  };
  assert.ok(languages.includes("C++") && languages.includes("JavaScript"));
  assert.deepEqual(await search(" 开源  OR notes ", {
    language: "C++", sort: "stars", fetchImpl, repo, key: "ignored", draft: "ignored"
  }), { items: [], total: 0, incomplete: false });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].origin + calls[0].pathname, "https://api.github.com/search/repositories");
  assert.deepEqual(Object.fromEntries(calls[0].searchParams), {
    q: '"开源" "OR" "notes" is:public language:C++', per_page: "10", sort: "stars", order: "desc"
  });
  await search("C# .NET", { fetchImpl });
  assert.deepEqual(Object.fromEntries(calls[1].searchParams), { q: '"C#" ".NET" is:public', per_page: "10" });
  await search("editor", { sort: "updated", fetchImpl });
  assert.equal(calls[2].searchParams.get("sort"), "updated");
});

test("invalid queries, filters, repository identifiers and template paths never reach fetch", async () => {
  let calls = 0;
  const fetchImpl = () => { calls++; };
  for (const query of [null, " ", "…", "a".repeat(101), "org:name", "is：private", 'abc" OR def', "abc&token=x"]) {
    await assert.rejects(search(query, { fetchImpl }), { code: "invalid" });
  }
  for (const filters of [{ language: "Rust is:private" }, { sort: "name" }]) {
    await assert.rejects(search("notes", { ...filters, fetchImpl }), { code: "invalid" });
  }
  for (const invalid of ["other", "https://example.invalid/repo", "a/../b", "x/y#z"]) {
    await assert.rejects(list(invalid, { fetchImpl }), { code: "invalid" });
    await assert.rejects(read(invalid, file, { fetchImpl }), { code: "invalid" });
  }
  for (const bad of ["../file.md", "a\\b.yml", "%2Fother.yml", "a.yml#x", ".hidden.md", "file.js",
    "config.YAML", "bug.yml?ref=other", "a\0b.md", "a\u202eb.md", "bad\\u002f.md", "a".repeat(255) + ".md"]) {
    await assert.rejects(read(repo, bad, { fetchImpl }), { code: "invalid" });
  }
  assert.equal(calls, 0);
});

test("only clearly public repositories with safe identifiers survive, unknown fields stay null", async () => {
  const row = { full_name: repo, private: false, visibility: "public" };
  const data = await search("editor", { fetchImpl: () => results([
    { ...row, html_url: "https://github.com/sample/editor", description: "Hello\u202e!\nWorld",
      stargazers_count: 0, language: "Rust", updated_at: "2026-02-03T05:06:07Z", archived: false },
    { full_name: "owner/other", private: false, stargazers_count: -42, language: {},
      updated_at: "2025-02-31T01:00:00Z" },
    { ...row, full_name: "sample/editor" },
    { ...row, full_name: "owner/secret", private: true },
    { ...row, full_name: "owner/internal", visibility: "internal" },
    { full_name: "unknown/visibility" },
    { ...row, full_name: "owner/redirect", html_url: "https://example.invalid/redirect" },
    { ...row, full_name: "a/other?ref=x" }, null
  ]) });
  assert.equal(data.incomplete, true);
  assert.deepEqual(data.items, [
    { name: repo, url: "https://github.com/" + repo, description: "Hello ! World",
      stars: 0, language: "Rust", updated: "2026-02-03T05:06:07Z", archived: false },
    { name: "owner/other", url: "https://github.com/owner/other", description: null,
      stars: null, language: null, updated: null, archived: null }
  ]);
});

test("search preserves GitHub ordering, caps results and flags incomplete responses", async () => {
  const items = Array.from({ length: 14 }, (_, i) => ({ full_name: "org/app-" + i, visibility: "public" }));
  const data = await search("editor", { fetchImpl: () => results(items, { total_count: 400 }) });
  assert.equal(data.total, 400);
  assert.equal(data.items.length, 10);
  assert.equal(data.items[9].name, "org/app-9");
  const partial = await search("editor", {
    fetchImpl: () => results([], { incomplete_results: true })
  });
  assert.equal(partial.incomplete, true);
  await assert.rejects(search("editor", { fetchImpl: () => Response.json({}) }), { code: "api" });
});

test("template listing and file reading are independent, anonymous, path-bound operations", async () => {
  const sample = "name: 故障报告\nbody: []\n";
  const body = doc(file, sample, { download_url: "https://example.invalid/ignored" });
  body.content = body.content.match(/.{1,12}/g).join("\n");
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push(url);
    assertAnonymous(options);
    return calls.length === 1 ? Response.json([
      listing(file), listing("config.yml"), listing("Config.YAML"), listing("notes.txt"),
      { ...listing("broken.yml"), path: "other/broken.yml" }, { ...listing("dir.md"), type: "dir" },
      listing("Feature.MD"), listing("Feature.MD"), listing("new.yaml"), listing("../bad.md"),
      { ...listing("linked.yml"), type: "symlink" }
    ]) : Response.json(body);
  };
  assert.deepEqual(await list(repo, { fetchImpl }), {
    files: [file, "Feature.MD", "new.yaml"], incomplete: true
  });
  assert.deepEqual(calls, [base]);
  assert.equal(await read(repo, file, { fetchImpl }), sample);
  assert.deepEqual(calls, [base, base + "/" + encodeURIComponent(file)]);
});

test("empty and very large template directories are handled without extra requests", async () => {
  const empty = await list(repo, { fetchImpl: () => Response.json([listing("config.yml")]) });
  assert.deepEqual(empty, { files: [], incomplete: false });
  const many = await list(repo, { fetchImpl: () => Response.json(
    Array.from({ length: 52 }, (_, i) => listing("report-" + i + ".md"))
  ) });
  assert.equal(many.files.length, 50);
  assert.equal(many.incomplete, true);
  await assert.rejects(list(repo, { fetchImpl: () => Response.json({}) }), { code: "api" });
});

test("rejects missing metadata, mismatched paths, invalid encodings, binary and oversized files", async () => {
  const sample = doc(file, "name: bug");
  for (const change of [{ type: "symlink" }, { name: "other.md" }, { path: "other.md" }, { size: 3 }]) {
    await assert.rejects(readWith({ ...sample, ...change }), { code: "api" });
  }
  for (const change of [{ encoding: "none" }, { content: "oops!!!" }, { content: "??!!" }]) {
    await assert.rejects(readWith({ ...sample, ...change }), { code: "unsupported" });
  }
  for (const bytes of [[0xff, 0xfe], [0, 0]]) {
    await assert.rejects(readWith(doc(file, Buffer.from(bytes))), { code: "unsupported" });
  }
  await assert.rejects(readWith({ ...sample, size: 200000 }), { code: "tooLarge" });
  await assert.rejects(readWith(doc(file, "a".repeat(131073), { size: 1 })), { code: "tooLarge" });
  assert.equal((await readWith(doc(file, "a".repeat(131072)))).length, 131072);
});

test("search, list and read distinguish inaccessible data, rate limits, offline errors and cancellation", async () => {
  for (const call of [opts => search("notes", opts), opts => list(repo, opts), opts => read(repo, file, opts)]) {
    await assert.rejects(call({ fetchImpl: () => new Response(null, { status: 404 }) }), { code: "missing" });
    await assert.rejects(call({ fetchImpl: () => Response.json({ message: "Secondary rate limit" },
      { status: 403 }) }), { code: "rate" });
    await assert.rejects(call({ fetchImpl: () => new Response(null, { status: 429,
      headers: { "Retry-After": "40" } }) }), error => error.code === "rate" && error.retryAt > Date.now());
    await assert.rejects(call({ fetchImpl: () => { throw new TypeError("Simulated offline"); } }), { code: "network" });
    await assert.rejects(call({ fetchImpl: () => new Response("{") }), { code: "api" });
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(call({ signal: controller.signal, fetchImpl: () => assert.fail("unexpected request") }),
      { name: "AbortError" });
  }
});
