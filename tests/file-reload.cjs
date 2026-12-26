// Optional regression check with a locally installed Chrome. No browser driver,
// running server, existing profile or real search is involved.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { spawnSync } = require("node:child_process");

const chrome = process.argv[2] || (process.platform === "win32"
  ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
  : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : "google-chrome");
const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "issue-workbench-reload-"));
const profile = path.join(temp, "profile");
const title = "Only a title - refresh check";

function render(file) {
  const result = spawnSync(chrome, [
    "--headless", "--no-first-run", "--no-default-browser-check",
    "--disable-background-networking", "--disable-component-update",
    "--user-data-dir=" + profile, "--virtual-time-budget=3000", "--dump-dom",
    pathToFileURL(file).href
  ], { encoding: "utf8", timeout: 25000, windowsHide: true });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.slice(-500));
  assert.ok(result.stdout.includes('id="title"') && result.stdout.includes('id="steps"'),
    "Chrome did not render the editor fields. " + result.stderr.slice(-300));
  return result.stdout;
}

try {
  const entry = path.join(root, "index.html");
  render(entry);
  console.log("PASS Chrome loaded the original index.html via file://");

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
      if (input.value !== sample) return marker("missing-title");
      if (preview.hidden || preview.textContent !== sample) return marker("missing-preview");
      if (document.getElementById("description").value) return marker("unexpected-description");
      return marker("restored");
    }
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
