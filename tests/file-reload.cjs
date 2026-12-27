// Optional regression check with locally installed Chrome or Edge. No browser driver,
// running server, existing profile or real search is involved.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");

const { executable } = require("./browser-run.cjs");
const browser = executable(process.argv[2] || "chrome");
const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "issue-workbench-reload-"));
const profile = path.join(temp, "profile");
const title = "Only a title - refresh check";

function render(file) {
  const result = spawnSync(browser, [
    "--headless", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--host-resolver-rules=MAP * ~NOTFOUND",
    "--disable-background-networking", "--disable-component-update",
    "--user-data-dir=" + profile, "--virtual-time-budget=3000", "--dump-dom",
    pathToFileURL(file).href
  ], { encoding: "utf8", timeout: 25000, windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, "Headless browser exited unexpectedly");
  assert.ok(result.stdout.includes('id="title"') && result.stdout.includes('id="steps"'),
    "The browser did not render the editor fields.");
  return result.stdout;
}

try {
  const entry = path.join(root, "index.html");
  render(entry);
  console.log("PASS Browser loaded the original index.html via file://");

  // Instrument only an isolated copy. The real app handles input, autosave,
  // initialization after location.reload(), and all localStorage access.
  const html = fs.readFileSync(entry, "utf8");
  for (const [, name] of html.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css|svg))"/g)) {
    fs.copyFileSync(path.join(root, name), path.join(temp, name));
  }
  const fixture = path.join(temp, "index.html");
  fs.writeFileSync(fixture, html.replace("</head>", '<script defer src="check.js"></script></head>'));
  function checkReload(sample) {
    const marker = text => { document.body.dataset.reloadCheck = text; };
    const input = document.getElementById("title");
    const preview = document.getElementById("preview");
    const isReload = performance.getEntriesByType("navigation")[0].type === "reload";
    if (!input || !document.getElementById("steps")) return marker("missing-fields");
    if (isReload) {
      if (document.getElementById("write-view").hidden) return marker("draft-not-visible");
      if (input.value !== sample) return marker("missing-title");
      if (preview.hidden || preview.textContent !== sample) return marker("missing-preview");
      if (document.getElementById("description").value) return marker("unexpected-description");
      return marker("restored");
    }
    if (document.getElementById("discover-view").hidden) return marker("missing-discovery");
    document.getElementById("nav-templates").click();
    if (document.getElementById("templates-view").hidden) return marker("missing-templates");
    document.getElementById("nav-write").click();
    if (document.getElementById("write-view").hidden) return marker("missing-editor");
    input.value = sample;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    marker("entered");
    setTimeout(() => {
      if (document.getElementById("storage").dataset.state !== "saved") return marker("unsaved");
      marker("saved");
      location.reload();
    }, 500);
  }
  fs.writeFileSync(path.join(temp, "check.js"), "(" + checkReload.toString() + ")(" + JSON.stringify(title) + ");");
  const dom = render(fixture);
  const state = dom.match(/data-reload-check="([^"]+)"/)?.[1];
  assert.equal(state, "restored", "Title-only file:// reload failed at " + state);
  console.log("PASS Title-only input, autosave, reload, editor fields, restored title and preview");

  // Exercise the actual file:// UI with a tiny original form. No external
  // service is used, even if the app requests an unexpected URL.
  async function checkFileTemplate() {
    const get = id => document.getElementById(id);
    const mark = value => { document.body.dataset.formCheck = value; };
    const directory = ".github/ISSUE_TEMPLATE";
    const path = "/repos/example/notes/contents/" + directory;
    const item = { type: "file", name: "field.yml", path: directory + "/field.yml" };
    const source = String.raw`name: "\U0001F331 Seed"
labels: examples, demo
body:
  - type: input
    attributes:
      label: Variety
    validations:
      required: true`;
    let listed = 0, read = 0;
    window.fetch = async url => {
      const route = new URL(url).pathname;
      if (route === path) {
        listed++;
        return Response.json([item]);
      }
      if (route === path + "/" + item.name) {
        read++;
        return Response.json({ ...item, encoding: "base64", content: btoa(source), size: source.length });
      }
      throw new Error("Unexpected request");
    };
    async function request(id) {
      const button = get(id);
      if (button.disabled) return false;
      button.click();
      // Reading a Response body can take more than one browser task.
      for (let i = 0; button.disabled && i < 40; i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      return !button.disabled && !get("template-status").classList.contains("error");
    }
    get("nav-templates").click();
    const answer = () => get("template-form").querySelector("input");
    if (performance.getEntriesByType("navigation")[0].type === "reload") {
      if (answer() || get("template-backup").hidden) return mark("not-offered");
      get("restore-template").click();
      if (answer()?.value !== "test variety" || listed || read ||
          get("template-check-status").textContent) return mark("restore-failed");
      get("delete-backup").click();
      get("confirm-backup").click();
      if (!get("template-backup").hidden || answer()?.value !== "test variety" ||
          sessionStorage.getItem("issue-workbench:template-tab:v1") !== null) return mark("not-cleared");
      return mark("preserved");
    }
    const repo = get("template-repo");
    repo.value = "example/notes";
    repo.dispatchEvent(new Event("input"));
    if (!await request("list-templates")) return mark("listing");
    const file = get("template-file");
    if (file.disabled) return mark("no-files");
    file.value = item.name;
    file.dispatchEvent(new Event("change"));
    if (!await request("read-template")) return mark("reading");
    if (get("template-source").textContent !== source) return mark("source-missing");
    if (!answer()) return mark("unrecognized");
    if (get("form-name").textContent !== "🌱 Seed") return mark("wrong-name");
    get("check-template").click();
    if (answer().getAttribute("aria-invalid") !== "true") return mark("missing-rule");
    answer().value = "test variety";
    answer().dispatchEvent(new Event("input"));
    if (!await request("list-templates") || listed !== 2) return mark("relisting");
    if (file.value !== item.name || answer()?.value !== "test variety") return mark("lost-on-list");
    if (!await request("read-template") || read !== 2) return mark("rereading");
    if (answer()?.value !== "test variety" || answer().getAttribute("aria-invalid") !== "false" ||
        get("template-replace-dialog").open) return mark("lost-on-read");
    get("backup-template").click();
    if (!get("backup-dialog").open || !get("template-backup").hidden) return mark("no-consent");
    get("confirm-backup").click();
    if (get("template-backup").hidden) return mark("no-backup");
    location.reload();
  }
  fs.writeFileSync(path.join(temp, "check.js"), "(" + checkFileTemplate.toString() + ")();");
  const result = render(fixture).match(/data-form-check="([^"]+)"/)?.[1];
  assert.equal(result, "preserved", "Mock file:// template check failed at " + result);
  console.log("PASS file:// Unicode form, required rule, answers after listing and rereading");
  console.log("PASS Confirmed session backup, offline restore after reload and explicit deletion");
  fs.writeFileSync(fixture, html);
  const reopened = render(fixture);
  assert.ok(reopened.includes("<h1>" + title + "</h1>"), "The saved title was not restored on reopen");
  console.log("PASS Reopening the uninstrumented page in the test profile restores the draft");
} finally {
  // mkdtemp created a unique directory for this test only.
  const resolved = fs.realpathSync(temp);
  if (path.dirname(resolved) === fs.realpathSync(os.tmpdir()) &&
      /^issue-workbench-reload-[a-zA-Z0-9]{6}$/.test(path.basename(resolved))) {
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}
