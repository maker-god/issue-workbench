"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

require("../privacy.js");
require("../agents.js");
const { plan } = globalThis.IssueAgents;
const models = { duplicate: "match", completeness: "review", privacy: "check" };
const draft = {
  lang: "en", type: "bug", repo: "ignored/project",
  fields: [
    { id: "title", label: "Issue title", required: true, value: "Copy button unavailable" },
    { id: "description", label: "Description", required: true, value: "Only with the keyboard" },
    { id: "steps", label: "Steps", required: true, value: "Demo contact user＠example.invalid" },
    { id: "environment", label: "Environment", required: false, value: "" }
  ],
  candidates: [
    { number: 4, title: "Copy button inaccessible", state: "open", url: "not shared" },
    { number: 6, title: "token=example", state: "closed" }
  ]
};
const input = job => JSON.parse(job.messages[1].content);

test("each role receives only its own screened data and model without altering the draft", () => {
  const original = structuredClone(draft);
  const { jobs, withheld, candidateCount } = plan(draft, models);
  assert.equal(candidateCount, 1);
  assert.deepEqual(withheld, ["Steps", "#6"]);
  assert.equal(jobs.length, 3);
  for (const job of jobs) {
    assert.equal(job.model, models[job.role]);
    assert.deepEqual(job.messages.map(item => item.role), ["system", "user"]);
    assert.doesNotMatch(JSON.stringify(job), /Demo contact|token=example|not shared|ignored\/project|example\.invalid/);
  }
  assert.deepEqual(input(jobs[0]), {
    title: draft.fields[0].value,
    candidates: [{ number: 4, title: "Copy button inaccessible", state: "open" }]
  });
  for (const job of jobs.slice(1)) {
    const data = input(job);
    assert.equal(data.template, "bug");
    assert.equal(data.candidates, undefined);
    assert.equal(data.fields[1].value, draft.fields[1].value);
    assert.deepEqual(data.fields[2], { id: "steps", label: "Steps", required: true, withheld: true });
    assert.equal(data.fields[3].required, false);
    assert.equal(data.fields[3].value, "");
  }
  assert.deepEqual(draft, original);
});

test("unusable titles leave no comparison data and roles receive localized instructions", () => {
  for (const value of ["", "临时密码：example", "reader@example.invalid"]) {
    const fields = [{ ...draft.fields[0], value }];
    const { jobs, candidateCount } = plan({ ...draft, fields, lang: "zh" }, models);
    assert.equal(candidateCount, 0);
    assert.deepEqual(input(jobs[0]), { title: "", candidates: [] });
    assert.match(jobs[0].messages[0].content, /无法判断/);
    assert.equal(new Set(jobs.map(job => job.messages[0].content)).size, 3);
    assert.doesNotMatch(JSON.stringify(jobs), /reader@|临时密码/);
  }
});
