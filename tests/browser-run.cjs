// Run the existing simulated browser suite with a clean Chromium profile.
// Usage: node tests/browser-run.cjs [chrome|edge|path-to-browser]
"use strict";

const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { promisify } = require("node:util");
const execFile = promisify(require("node:child_process").execFile);
const root = path.resolve(__dirname, "..");
const host = "127.0.0.1";

function executable(choice) {
  if (!["chrome", "edge"].includes(choice)) return path.resolve(choice);
  const edge = choice === "edge";
  if (process.platform === "win32") {
    const relative = edge ? "Microsoft/Edge/Application/msedge.exe" : "Google/Chrome/Application/chrome.exe";
    const dirs = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA];
    const file = dirs.filter(Boolean).map(dir => path.join(dir, relative)).find(name => fs.existsSync(name));
    if (!file) throw new Error("Browser not found. Pass the path of an installed browser.");
    return file;
  }
  if (process.platform === "darwin") {
    const name = edge ? "Microsoft Edge" : "Google Chrome";
    return "/Applications/" + name + ".app/Contents/MacOS/" + name;
  }
  return edge ? "microsoft-edge" : "google-chrome";
}

function testServer() {
  // Serve an in-memory snapshot, never turn an HTTP request into a file path.
  const resources = new Map();
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };
  function include(name) {
    const file = path.join(root, name);
    if (!fs.lstatSync(file).isFile()) throw new Error("Expected a regular test asset.");
    resources.set("/" + name, fs.readFileSync(file));
  }
  include("tests/browser.html");
  include("tests/browser.js");
  include("index.html");
  const html = resources.get("/index.html").toString("utf8");
  for (const [, name] of html.matchAll(/(?:src|href)="([\w.-]+\.(?:js|css|svg))"/g)) include(name);
  const server = http.createServer((req, res) => {
    if (req.method !== "GET" || req.headers.host !== host + ":" + server.address().port ||
        !resources.has(req.url)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": types[path.extname(req.url)] + "; charset=utf-8",
      "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(resources.get(req.url));
  });
  return server;
}

function report(html) {
  const summary = /<p id="summary"[^>]*data-pass="(true|false)"[^>]*>(\d+) passed, (\d+) failed<\/p>/.exec(html);
  const checks = [...html.matchAll(/<li data-pass="(true|false)">([^<]*)<\/li>/g)];
  const failures = checks.filter(row => row[1] === "false");
  for (const row of failures) console.error(row[2]);
  if (!summary || !checks.length || Number(summary[2]) !== checks.length - failures.length ||
      Number(summary[3]) !== failures.length) {
    throw new Error("Browser suite incomplete or inconsistent. Completed checks: " + checks.length);
  }
  console.log(summary[2] + " passed, " + summary[3] + " failed");
  if (summary[1] !== "true" || failures.length) process.exitCode = 1;
}

async function main() {
  const browser = executable(process.argv[2] || "chrome");
  const server = testServer();
  const base = fs.realpathSync(os.tmpdir());
  const profile = fs.mkdtempSync(path.join(base, "issue-workbench-browser-"));
  try {
    server.listen(0, host);
    await once(server, "listening");
    const url = "http://" + host + ":" + server.address().port + "/tests/browser.html";
    const { stdout } = await execFile(browser, [
      "--headless", "--no-first-run", "--no-default-browser-check", "--disable-sync",
      "--disable-extensions", "--disable-background-networking", "--disable-component-update",
      "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "--disable-background-timer-throttling", "--user-data-dir=" + profile,
      "--virtual-time-budget=60000", "--dump-dom", url
    ], { encoding: "utf8", timeout: 45000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
    report(stdout);
  } finally {
    server.close();
    server.closeAllConnections();
    if (fs.realpathSync(profile) === profile && path.dirname(profile) === base &&
        /^issue-workbench-browser-[a-zA-Z0-9]{6}$/.test(path.basename(profile))) {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
    } else {
      throw new Error("Test profile path changed. Automatic cleanup skipped.");
    }
  }
}

module.exports = { executable };
if (require.main === module) main().catch(error => {
  console.error(error.killed ? "Browser test timed out." :
    error.code !== undefined ? "Browser test error (" + error.code + "). Check browser path and permissions." :
      error.message);
  process.exitCode = 1;
});
