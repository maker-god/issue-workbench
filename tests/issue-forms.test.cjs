"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, missing, validAnswers } = require("../issue-forms.js");

const form = [
  "---",
  "name: Bug report # English name",
  "description: 'Tell us what''s broken #1'",
  'title: "[Bug]: "',
  'labels: ["bug", "needs triage"]',
  "assignees: []",
  "body:",
  "  - type: markdown",
  "    attributes:",
  "      value: |",
  "        # Thanks",
  "        See <img src=x> and https://example.invalid/docs#intro",
  "  - type: input",
  "    id: version",
  "    attributes:",
  "      label: 版本",
  '      placeholder: "1.0"',
  "    validations:",
  "      required: true # mandatory",
  "  - type: textarea",
  "    attributes:",
  "      label: Steps",
  "      description: >-",
  "        Include all steps",
  "        and any errors.",
  "      value: |-",
  "        1. Open",
  "        2. Select",
  "      render: shell",
  "    validations: { required: true }",
  "  - type: dropdown",
  "    attributes:",
  "      label: Platform",
  "      options:",
  "        - Mac",
  "        - Linux",
  "      default: 1",
  "    validations:",
  "      required: true",
  "  - type: dropdown",
  "    attributes:",
  "      label: Browsers",
  "      multiple: true",
  "      options: [Firefox, Chromium]",
  "    validations:",
  "      required: true",
  "  - type: checkboxes",
  "    attributes:",
  "      label: Checklist",
  "      options:",
  "        - label: I can help",
  "        - label: I checked existing issues",
  "          required: true",
  "        - label: I agree",
  "          required: true",
  "  - type: input",
  "    attributes:",
  "      label: Optional",
  "    validations:",
  "      required: false",
  "..."
].join("\n");

test("common Issue Forms, quoted metadata, comments and text blocks stay inert", () => {
  const result = parse("bug_report.YAML", "\uFEFF" + form.replaceAll("\n", "\r\n"));
  assert.equal(result.kind, "form");
  assert.equal(result.name, "Bug report");
  assert.equal(result.description, "Tell us what's broken #1");
  assert.equal(result.title, "[Bug]: ");
  const [note, version, steps, single, multiple, checklist, optional] = result.fields;
  assert.equal(note.value, "# Thanks\nSee <img src=x> and https://example.invalid/docs#intro\n");
  assert.equal(version.label, "版本");
  assert.equal(version.placeholder, "1.0");
  assert.equal(steps.description, "Include all steps and any errors.");
  assert.equal(steps.value, "1. Open\n2. Select");
  assert.equal(single.value, "Linux");
  assert.equal(multiple.multiple, true);
  assert.deepEqual(checklist.options.map(item => item.required), [false, true, true]);
  assert.equal(optional.required, false);
});

test("required fields reject blank answers, unknown choices and wrong checkbox selections", () => {
  const { fields } = parse("example.yml", form);
  assert.deepEqual(missing(fields, []), [1, 2, 3, 4, 5]);
  assert.deepEqual(missing(fields, ["", "  ", "steps", "None", [], [0, 1]]), [1, 3, 4, 5]);
  assert.deepEqual(missing(fields, ["", "v1", "steps", "Mac", ["Other"], ["1", "2"]]), [4, 5]);
  assert.deepEqual(missing(fields, ["", "v1", "steps", "Linux", ["Firefox"], [2, 1]]), []);
});

// Small original examples of the structures that appear together in public
// forms. Keep the YAML escapes intact until the reader sees them.
test("an escaped form name keeps dropdown rules and every mandatory checkbox", () => {
  const result = parse("bug.yml", String.raw`name: "\U0001F331 Garden"
labels: [field notes]
type: Bug
body:
  - type: dropdown
    attributes:
      label: Soil
      options: [Sand, Clay]
    validations:
      required: true
  - type: checkboxes
    attributes:
      label: Checks
      options:
        - label: Watered
          required: true
        - label: Measured
          required: true`);
  assert.equal(result.kind, "form");
  assert.equal(result.name, "🌱 Garden");
  assert.deepEqual(missing(result.fields, []), [0, 1]);
  assert.deepEqual(missing(result.fields, ["Sand", [1]]), [1]);
  assert.deepEqual(missing(result.fields, ["Clay", [0, 1]]), []);
});

test("an optional checklist never masks a required textarea after a Unicode name", () => {
  const result = parse("docs.yml", String.raw`name: "\U0001F4D0 Notes"
body:
  - type: checkboxes
    attributes:
      label: Topics
      options:
        - label: Diagrams
  - type: textarea
    attributes:
      label: Details
    validations: { required: true }`);
  assert.equal(result.kind, "form");
  assert.deepEqual(missing(result.fields, [[0], "   "]), [1]);
  assert.deepEqual(missing(result.fields, [[], "Page two"]), []);
});

test("only double quotes decode escapes, once, and block instructions stay inert", () => {
  const result = parse("example.yaml", String.raw`name: "\U0001F3AF \u4E2D\x21 \\U0001F331"
description: '\U0001F331'
body:
  - type: markdown
    attributes:
      value: |-
        \U0001F331
        required: true
  - type: input
    attributes:
      label: "\U00000022\U0000005Cu0041\" # \U0010FFFF" # end
      description: \U0001F331
    validations:
      required: true`);
  assert.equal(result.kind, "form");
  assert.equal(result.name, "🎯 中! \\U0001F331");
  assert.equal(result.description, "\\U0001F331");
  assert.equal(result.fields[0].value, "\\U0001F331\nrequired: true");
  assert.equal(result.fields[1].label, '"\\u0041" # ' + String.fromCodePoint(0x10ffff));
  assert.equal(result.fields[1].description, "\\U0001F331");
  assert.deepEqual(missing(result.fields, []), [1]);
});

test("bad escapes or quoted flags prevent all checks, even after valid fields", () => {
  for (const escape of [
    "\\U0001F33", "\\U0001F33Z", "\\U00110000", "\\UFFFFFFFF", "\\U0000D800",
    "\\uDE00", "\\U00000000", "\\u001b", "\\x7f", "\\xGG", "\\q", "\\u{1F331}"
  ]) {
    const invalid = form.replace("label: Optional", 'label: "' + escape + '"');
    assert.deepEqual(parse("form.yml", invalid), { kind: "unsupported" }, escape);
  }
  const quoted = form.replace("required: true", 'required: "\\U00000074rue"');
  assert.deepEqual(parse("form.yml", quoted), { kind: "unsupported" });
});

test("session answers must match every parsed field, even optional ones", () => {
  const { fields } = parse("example.yml", form);
  const values = ["", "v3", "Line\n2", "Mac", ["Firefox"], [0, 1], ""];
  assert.equal(validAnswers(fields, values), true);
  assert.equal(validAnswers(fields, ["", "", "", "", [], [], ""]), true);
  assert.equal(validAnswers(fields, values.slice(1)), false);
  assert.equal(validAnswers(fields, null), false);
  for (const [i, bad] of [[0, "instruction"], [1, "two\nlines"], [2, {}], [3, "absent"],
    [4, ["Firefox", "Firefox"]], [4, ["unknown"]], [4, [0]], [5, [3]], [5, [1, 1]],
    [5, ["0"]], [5, [-1]], [5, [0.5]], [6, null]]) {
    const copy = values.slice();
    copy[i] = bad;
    assert.equal(validAnswers(fields, copy), false);
  }
});

test("single and comma-separated metadata do not change explicit requirements", () => {
  const minimal = "body:\n- type: input\n  attributes:\n    label: Note\n  validations: { required: true }";
  for (const meta of ["labels: area/map", "labels: note, idea", "assignees: 'example, team'", "projects: sample/8, sample/9"]) {
    const result = parse("meta.yaml", meta + "\n" + minimal);
    assert.equal(result.kind, "form");
    assert.deepEqual(missing(result.fields, []), [0]);
  }
  for (const bad of ["labels: false", "labels: [one, , two]", "assignees: one,,two", "projects: { required: true }"]) {
    assert.deepEqual(parse("meta.yaml", bad + "\n" + minimal), { kind: "unsupported" });
  }
});

test("boolean render hints are ignored only on textareas and cannot mask unknown rules", () => {
  const memo = "body:\n- type: textarea\n  attributes:\n    label: Notes\n    render: true\n  validations:\n    required: true";
  for (const hint of ["true", "false"]) {
    const result = parse("memo.yml", memo.replace("render: true", "render: " + hint));
    assert.equal(result.fields[0].nonstandardRender, true);
    assert.deepEqual(missing(result.fields, [" "]), [0]);
    assert.deepEqual(missing(result.fields, ["A"]), []);
  }
  for (const bad of [memo.replace("textarea", "input"), memo.replace("render: true", "render: [true]"),
    memo.replace("required: true", "required: 'true'"), memo + "\n    pattern: example"]) {
    assert.deepEqual(parse("memo.yml", bad), { kind: "unsupported" });
  }
});

test("quoted inline choices keep punctuation, escapes and indexes as written", () => {
  const sample = options => parse("choices.yml", [
    "body:", "- type: dropdown", "  attributes:", "    label: Route",
    "    options: " + options, "    default: 1", "  validations: { required: true }"
  ].join("\n"));
  const result = sample(`["East, West", 'It''s [near] #1', "Say \\"A\\"", C#, ] # end`);
  assert.deepEqual(result.fields[0].options.map(o => o.label), ["East, West", "It's [near] #1", 'Say "A"', "C#"]);
  assert.equal(result.fields[0].value, "It's [near] #1");
  assert.deepEqual(missing(result.fields, ["West"]), [0]);
  for (const options of ['["East, West", "East, West"]', '[A, [B]]', '[A,,B]', '[A, B # note]',
    '[A, "B" C]', '[A, "B]', "[A, 'B' 'C']", "[A, B] extra", "[A, B", "[A, None]", "[A, n/a]"]) {
    assert.deepEqual(sample(options), { kind: "unsupported" }, options);
  }
});

test("Markdown remains reference only and headings never infer required fields", () => {
  assert.deepEqual(parse("bug.MD", "---\nrequired: true\n---\n## Steps *"), { kind: "markdown" });
  assert.deepEqual(parse("form.txt", form), { kind: "unsupported" });
  const simple = parse("feature.yml", [
    "body:",
    "- type: textarea",
    "  attributes:",
    "    label: Required *",
    "    description: Required",
    "    value: |",
    "      validations:",
    "        required: true",
    "- type: checkboxes",
    "  attributes:",
    "    label: Check",
    "    options:",
    "    - label: Required *"
  ].join("\n"));
  assert.equal(simple.kind, "form");
  assert.deepEqual(missing(simple.fields, []), []);
});

test("rejects incomplete, ambiguous and unknown validations for the entire file", () => {
  for (const source of [
    "not a form", "name: Test", "body: []", "body:\n  - type: input",
    "body:\n  - type: markdown\n    attributes:\n      value: Instructions",
    form.replace("type: checkboxes", "type: other"),
    form.replace("required: true", 'required: "true"'),
    form.replace("required: true", "required: sometimes"),
    form.replace("required: true", "required: true\n      regex: foo"),
    form.replace("required: true", "other: true"),
    form.replace("required: true", "required: false\n      required: true"),
    form.replace("type: textarea", "type: textarea\n    id: version"),
    form.replace("label: 版本", "label: 版本\n       unclear: true"),
    form.replace("label: 版本", "label: Test: example"),
    form.replace("label: 版本", "label: 'Unclosed"),
    form.replace("label: 版本", "other: Test"),
    form.replace("type: input", "type: input\n    type: textarea"),
    form.replace("default: 1", "default: 2"),
    form.replace("multiple: true", "multiple: yes"),
    form.replace("[Firefox, Chromium]", "[Firefox, Firefox]"),
    form.replace("required: true", "required: [true]"),
    form.replace("label: I agree", "label: I agree\n          checked: true"),
    form.replace("label: I agree", "label: I agree\n    validations:\n      required: true"),
    form + "\n---\n" + form
  ]) assert.deepEqual(parse("bug.yml", source), { kind: "unsupported" });
});

test("no anchors, aliases, object keys, control codes, excessive nesting or oversized forms", () => {
  for (const bad of [
    "name: &name Foo", "name: *alias", "name: !custom", "name: >>", "name: !!binary",
    "name: \tinvalid", "name: bad\u0000value", "__proto__: unsafe", "constructor: foo",
    "name: {a: 1}", "name: 'file'\nsystem: unexpected"
  ]) {
    assert.deepEqual(parse("bug.yml", form.replace("name: Bug report", bad)), { kind: "unsupported" });
  }
  for (const source of [
    "\n".repeat(4096) + form,
    " ".repeat(131072) + form,
    Array.from({ length: 40 }, (_, i) => " ".repeat(i) + "body:").join("\n") + "\n" + " ".repeat(40) + "END",
    "body:\n" + "  - type: input\n    attributes:\n      label: Demo\n".repeat(81),
    "body:\n  - type: dropdown\n    attributes:\n      label: Demo\n      options:\n" +
      Array.from({ length: 129 }, (_, i) => "        - Option " + i).join("\n")
  ]) assert.deepEqual(parse("form.yml", source), { kind: "unsupported" });
});
