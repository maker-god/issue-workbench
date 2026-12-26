"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
require("../privacy.js");

const { scan } = globalThis.IssuePrivacy;

function expectCategory(category, examples) {
  for (const text of examples) {
    assert.deepEqual(scan(text), [category], text);
  }
}

test("recognizes common credential formats and configuration snippets", () => {
  expectCategory("credential", [
    "ghp_" + "EXAMPLE".repeat(5),
    "github_pat_" + "NOT_A_TOKEN".repeat(3),
    "sk-" + "example_only_1234",
    "AKIA" + "EXAMPLE0".repeat(2),
    "eyJexample.fakePayload.fakeSignature",
    "-----BEGIN RSA PRIVATE KEY-----",
    "-----BEGIN OPENSSH PRIVATE KEY-----",
    "Authorization: Bearer example-only",
    "Authorization: Basic ZmFrZTpmYWtl",
    "https://tester:example@demo.invalid/",
    '  "apiKey": "example-only"',
    "export DEMO_ACCESS_TOKEN='example'",
    "client_secret = fake",
    "password: `example`",
    "用户密码：示例",
    "密钥=示例",
  ]);
});

test("spots contact information in prose and logs", () => {
  expectCategory("email", [
    "记录：test+issue@sub.example.invalid。",
    "示例@测试.无效",
    "ａｂｃ＠ｅｘａｍｐｌｅ．ｉｎｖａｌｉｄ",
  ]);
  expectCategory("phone", [
    "手机号：138 0000 0000",
    "+86-138-0000-0000",
    "010-00000000",
    "Call (202) 555-0100",
    "+44 20 7946 0000",
  ]);
});

test("spots network addresses and user-specific paths", () => {
  expectCategory("ip", [
    "http://192.0.2.123:8000/",
    "服务器地址为198.51.100.44。",
    "http://[2001:db8::123]:8080/",
    "localhost ::1",
    "2001:db8:0001:0002:0003:0004:0005:0006",
  ]);
  expectCategory("path", [
    "C:\\Users\\sample\\logs",
    "file:///Users/sample/logs",
    "见 /home/测试用户/log",
    "/mnt/c/Users/example/.config",
  ]);
});

test("returns only category labels, once each, with no state between scans", () => {
  const draft = [
    "example@example.invalid",
    "again@example.invalid",
    "tel: +1 202 555 0100",
    "192.0.2.12",
    "token=example",
    "password=example",
    "file:///home/example",
  ].join("\n");
  assert.deepEqual(scan(draft), ["credential", "email", "phone", "ip", "path"]);
  assert.deepEqual(scan(""), []);
  assert.deepEqual(scan("Only some text"), []);
});

test("ignores common issue content, placeholders and invalid addresses", () => {
  for (const text of [
    "v1.2.3.4, 2025-01-02 10:15:05, at commit abc1234; issue #123",
    "Run @scope/package and ping @maintainer",
    "https://docs.example.invalid/home/config",
    "密码：***   API_KEY=<redacted>   token: [REDACTED]",
    "Client secret: null, token=REDACTED, PASSWORD=${PASSWORD}",
    "999.999.999.999, 2001:db8::12::34",
    "Click the password reset link. 令牌过期后无法刷新。",
    "timestamp=1700000000",
  ]) assert.deepEqual(scan(text), [], text);
});

test("finds a hint at the end of a long pasted log", () => {
  const log = "a".repeat(100_000) + "@ " + "a.".repeat(50_000) + "\n";
  assert.deepEqual(scan(log + "password=example"), ["credential"]);
});
