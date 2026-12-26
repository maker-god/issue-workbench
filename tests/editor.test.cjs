"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

require("../i18n.js");
require("../markdown.js");

const html = fs.readFileSync(require.resolve("../index.html"), "utf8");
const app = ["app", "agents", "discovery"].map(name => fs.readFileSync(require.resolve("../" + name + ".js"), "utf8")).join("\n");
const { compose } = globalThis.IssueMarkdown;

test("all UI labels referenced by the markup and literal calls have both translations", () => {
  const keys = new Set([
    ...Array.from(html.matchAll(/data-i18n="(\w+)"/g), match => match[1]),
    ...Array.from(app.matchAll(/\bt\("(\w+)"/g), match => match[1])
  ]);
  assert.ok(keys.has("toPreview") && keys.has("toEditor") && keys.has("exportWarning"));
  for (const key of keys) assert.ok(IssueText[key], "Missing translation " + key);
  for (const [key, pair] of Object.entries(IssueText)) {
    assert.ok(pair.length === 2 && pair.every(text => typeof text === "string" && text.trim()), key);
    const params = text => [...text.matchAll(/\{\d+\}/g)].map(match => match[0]).sort();
    assert.deepEqual(params(pair[0]), params(pair[1]), "Unmatched placeholders in " + key);
  }
});

test("the page loads resources from the project and scripts in dependency order", () => {
  const scripts = Array.from(html.matchAll(/<script src="([^"]+)" defer>/g), match => match[1]);
  assert.equal(scripts.at(-1), "app.js");
  for (const name of ["i18n", "privacy", "github", "markdown", "models", "agents", "repositories", "issue-forms", "discovery"]) {
    assert.ok(scripts.includes(name + ".js"));
  }
  for (const [, src] of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
    assert.match(src, /^[\w.-]+$/);
    assert.ok(fs.existsSync(require.resolve("../" + src)), src);
  }
});

test("Markdown composition supports empty, title-only and incomplete drafts", () => {
  const empty = [{ label: "Environment", text: "  " }];
  assert.equal(compose(" ", empty), "");
  assert.equal(compose(" 标题 ", empty), "# 标题");
  assert.equal(compose("", [{ label: "描述", text: "内容" }]), "## 描述\n\n内容");
  const steps = "1. Open\n2. Select **Export**\n   - Choose CSV";
  assert.equal(compose("Export", [...empty, { label: "Steps", text: "\n" + steps + "\n" }]),
    "# Export\n\n## Steps\n\n" + steps);
});
