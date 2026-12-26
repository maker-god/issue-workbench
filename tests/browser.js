// The fixture runs first inside the frame, before any application scripts.
if (location.href === "about:srcdoc") {
  parent.installFixture(window);
} else {
  runTests();
}

async function runTests() {
  const summary = document.getElementById("summary");
  const storage = new Map();
  const session = new Map();
  const mockKey = "browser-fixture-only";
  let storedKey = false;
  const requests = [];
  const title = "Modal loses focus";
  const issueUrl = "https://github.com/example/demo/issues/17";
  let clipboard, download, blob, frame, app, response, rejectClipboard, rejectStorage;
  let passed = 0, failed = 0;
  const fetchMock = async url => {
    requests.push(new URL(url));
    if (response === "offline") throw new TypeError("Simulated connection failure");
    if (response === "limited") return new Response(null, { status: 429 });
    if (response === "empty") return Response.json({ total_count: 0, items: [] });
    return Response.json({
      total_count: 1, incomplete_results: false,
      items: [{ number: 17, title, html_url: issueUrl, state: "open" }]
    });
  };
  window.installFixture = win => {
    for (const [property, store] of [["localStorage", storage], ["sessionStorage", session]]) {
      Object.defineProperty(win, property, { value: {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => {
          if (rejectStorage) throw new Error("Quota reached");
          if (String(key).includes(mockKey) || String(value).includes(mockKey)) storedKey = true;
          store.set(key, String(value));
        },
        removeItem: key => store.delete(key)
      } });
    }
    win.fetch = fetchMock;
    Object.defineProperty(win.navigator, "clipboard", {
      value: { writeText: async text => {
        if (rejectClipboard) throw new Error("Clipboard disabled");
        clipboard = text;
      } }
    });
    win.document.execCommand = () => false;
    win.URL.createObjectURL = file => { blob = file; return "blob:mock"; };
    win.HTMLAnchorElement.prototype.click = function () { download = this.download; };
  };

  function check(condition, label) {
    const row = document.createElement("li");
    row.dataset.pass = Boolean(condition);
    row.textContent = (condition ? "PASS  " : "FAIL  ") + label;
    document.getElementById("checks").append(row);
    if (condition) passed++;
    else failed++;
  }
  async function until(predicate) {
    const end = performance.now() + 2500;
    while (!predicate() && performance.now() < end) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    return predicate();
  }
  const get = id => app.document.getElementById(id);
  const click = id => get(id).click();
  function type(id, text) {
    const field = get(id);
    field.value = text;
    field.dispatchEvent(new app.Event("input", { bubbles: true }));
  }

  async function testModelReview() {
    const endpoint = "https://models.example.invalid/v1/chat/completions";
    const roles = ["duplicate", "completeness", "privacy"];
    const agent = role => get("agent-" + role);
    const state = role => agent(role).dataset.state;
    const suggestion = role => "Suggestion from <b>" + role + "</b>";
    const visible = id => !get(id).closest("[hidden]");
    const calls = [];
    let sent = 0;
    click("lang-en");
    const email = "reader@example.invalid";
    const draftTitle = "Keyboard focus lost in dialog";
    type("title", draftTitle);
    type("description", "Private contact " + email);
    const original = get("source").textContent;
    // Supply one previously found candidate with a title distinct from the draft.
    const beforeSearch = requests.length;
    type("repo", "example/demo");
    response = "ok";
    click("search");
    await until(() => get("results").querySelector("a"));

    // Hold all replies until we have observed the three parallel requests.
    app.fetch = (url, options) => new Promise((resolve, reject) => {
      sent++;
      const data = JSON.parse(options.body);
      const role = roles.find(name => data.model === "fixture-" + name);
      calls.push({
        url: String(url), options, data, role,
        reply: () => resolve(Response.json({ choices: [{ message: { content: suggestion(role) } }] })),
        fail: () => reject(new app.TypeError("Simulated offline"))
      });
      options.signal?.addEventListener("abort", () => reject(new app.DOMException("Cancelled", "AbortError")));
    });
    function prepare(key) {
      calls.length = 0;
      click("review-setup");
      type("endpoint", endpoint);
      type("api-key", key);
      for (const role of roles) type("model-" + role, "fixture-" + role);
      click("prepare-review");
    }
    async function confirm() {
      click("confirm-review");
      if (!await until(() => calls.length >= 3)) throw Error("Expected three parallel model calls");
    }

    prepare(mockKey);
    check(visible("cost-note") && /may charge/i.test(get("cost-note").textContent) &&
      visible("screen-note") && /withheld/i.test(get("screen-note").textContent) &&
      /bearer/i.test(get("auth-note").textContent), "Preview explains charges, local filtering and authentication");
    click("change-settings");
    check(visible("agent-settings") && !visible("agent-confirm") && !sent,
      "Returning to settings sends nothing");
    type("endpoint", "https://other.example.invalid/v1/chat/completions");
    check(!get("api-key").value, "Changing the configured destination discards the previous key");
    type("endpoint", endpoint);
    type("api-key", mockKey);
    click("forget");
    check(!get("api-key").value, "Forget clears the temporary key");
    click("prepare-review");
    get("agent-confirm").querySelector(".dismiss").click();
    check(!get("agent-dialog").open && !sent, "Cancelling the send preview makes no requests");
    prepare(mockKey);
    const preview = get("payload").textContent;
    check(get("agent-dialog").open && get("api-key").type === "password" && !sent &&
      preview.includes(endpoint) && preview.includes(draftTitle) && !preview.includes(mockKey) &&
      !preview.includes(email), "Review preview omits the key and flagged text without sending");
    await confirm();
    check(!get("agent-dialog").open && calls.length === 3 && !visible("ack-review") &&
      roles.every(role => state(role) === "pending" && calls.some(call => call.role === role)),
      "Confirmation starts all three roles concurrently");
    check(requests.length === beforeSearch + 1 && sent === 3 &&
      calls.some(call => call.role === "duplicate" && call.options.body.includes(title)),
      "Duplicate review uses the previous candidate without searching GitHub again");
    check(calls.every(({ url, options, data }) =>
      url === endpoint && options.method === "POST" &&
      new Headers(options.headers).get("Authorization") === "Bearer " + mockKey &&
      !options.body.includes(mockKey) && !options.body.includes(email) &&
      !options.body.includes("Private contact") && options.credentials === "omit" &&
      (preview.includes(options.body) || preview.includes(JSON.stringify(data, null, 2)))),
      "Only the displayed bodies go to the configured endpoint, with key in header only");
    calls.forEach(call => call.reply());
    check(await until(() => roles.every(role => state(role) === "success")) &&
      roles.every(role => agent(role).textContent.includes(suggestion(role)) &&
        !agent(role).querySelector("b")), "Role responses render as plain text");
    check(visible("ack-review") && roles.every(role =>
      get("review-summary").textContent.includes(suggestion(role))) &&
      !get("review-summary").querySelector("b"), "Summary includes each recommendation as text");
    click("ack-review");
    check(get("ack-review").disabled && get("source").textContent === original &&
      get("title").value === draftTitle && get("description").value.includes(email),
      "Acknowledging a review never edits the draft");

    type("title", title + " on Escape");
    check(!visible("ack-review") && !get("review-summary").textContent.includes("Suggestion from") &&
      roles.every(role => !agent(role).textContent.includes("Suggestion from")),
      "Editing the title clears previous recommendations");
    prepare("");
    await confirm();
    calls.forEach(call => call.role === "privacy" ? call.fail() : call.reply());
    check(await until(() => state("privacy") === "network" && state("duplicate") === "success" &&
      state("completeness") === "success") && visible("ack-review") &&
      calls.every(call => !new Headers(call.options.headers).has("Authorization")),
      "One failed role leaves the others intact and keyless requests omit credentials");
    type("description", "A different body");
    check(!visible("ack-review") && !get("review-summary").textContent.includes("Suggestion from"),
      "Editing the body invalidates the review");
    prepare(mockKey);
    await confirm();
    click("cancel-review");
    check(await until(() => roles.every(role => state(role) === "cancelled")) &&
      calls.every(call => call.options.signal.aborted) && visible("ack-review"),
      "Cancellation aborts every pending role and ends the review");
    check(await until(() => get("storage").dataset.state === "saved") && !storedKey,
      "Draft autosave never writes the model key to local or session storage");
    click("clear");
    click("confirm-clear");
    check(!get("api-key").value && !get("title").value, "Clear also erases the in-memory model key");
    app.fetch = fetchMock;
  }

  try {
    if (!/^https?:$/.test(location.protocol)) throw Error("Use a local HTTP server.");
    const html = await (await fetch("../index.html")).text();
    if (!html.includes("<head>")) throw Error("Missing index.html or <head>.");
    // A second policy blocks all connections even if the fetch mock fails.
    const srcdoc = html.replace("base-uri 'none'", "base-uri 'self'").replace("<head>",
      '<head><meta http-equiv="Content-Security-Policy" content="connect-src \'none\'">' +
      '<base href="../"><script src="tests/browser.js"></script>');
    async function load() {
      frame?.remove();
      frame = document.createElement("iframe");
      frame.hidden = true;
      frame.srcdoc = srcdoc;
      await new Promise(resolve => {
        frame.onload = resolve;
        document.body.append(frame);
      });
      app = frame.contentWindow;
      if (app.fetch !== fetchMock) throw Error("Test environment did not load.");
    }

    await load();
    click("lang-zh");
    click("type-bug");
    type("title", title);
    await until(() => get("storage").dataset.state === "saved");
    await load();
    check(get("title")?.value === title && get("steps") && !get("description").value &&
      get("preview").textContent === title, "Reload after entering only the title restores the editor");
    get("about").dataset.i18n = "testMissingKey";
    click("lang-en");
    check(get("title").value === title && get("preview").textContent === title &&
      get("about").textContent === "testMissingKey", "Missing translation cannot interrupt editor initialization");
    get("about").dataset.i18n = "about";
    click("lang-zh");
    type("title", "  ");
    click("review");
    const flagged = id => get(id).getAttribute("aria-invalid") === "true";
    check(["title", "description", "steps"].every(flagged), "Review identifies missing fields");
    type("title", title);
    type("description", "Test <img src=x> text");
    type("steps", "1. Open modal");
    check(["title", "description", "steps"].every(id => !flagged(id)),
      "Filling the fields clears their warnings");
    check(get("preview").textContent.includes(title) &&
      get("preview").textContent.includes("Open modal") &&
      !get("preview").querySelector("img[src=x]"), "Preview updates and treats HTML as text");
    click("toggle-source");
    check(get("source").textContent.includes(title), "Markdown source includes the title");
    click("toggle-source");
    click("lang-en");
    check(app.document.documentElement.lang.startsWith("en") &&
      get("title").value === title, "Switching to English preserves text");
    const email = "reader@example.invalid";
    type("description", email);
    check(await until(() => /email/i.test(get("privacy-details").textContent)) &&
      !get("privacy-details").textContent.includes(email), "Privacy warning omits matched text");
    click("lang-zh");
    check(app.document.documentElement.lang.startsWith("zh") &&
      get("privacy-details").textContent.includes("邮箱"), "Chinese translation includes warnings");
    type("description", "Private draft body");
    click("type-feature");
    type("description", "Feature draft");
    click("type-bug");
    check(get("steps")?.value === "1. Open modal" &&
      get("description").value === "Private draft body", "Switching templates keeps the bug draft");
    check(await until(() => [...storage.values()].some(text => text.includes("Private draft body"))),
      "Changes autosave locally");
    await load();
    check(get("title").value === title && get("description").value === "Private draft body",
      "Reload restores saved fields");
    click("toggle-source");
    const markdown = get("source").textContent;
    click("copy");
    check(await until(() => clipboard === markdown) && markdown.includes(title),
      "Copy matches the Markdown source");
    click("download");
    check(/\.md$/i.test(download) && await blob.text() === markdown, "Download matches the source");
    rejectClipboard = true;
    click("copy");
    check(await until(() => get("manual-dialog").open) && get("manual-text").value === markdown,
      "Blocked clipboard shows a manual copy fallback");
    get("manual-dialog").close();
    rejectClipboard = false;

    click("lang-en");
    type("repo", "owner/repo extra");
    click("search");
    check(!requests.length && flagged("repo"), "Invalid repository is blocked before any request");
    type("repo", "example/demo");
    type("title", "Contact reader＠example.invalid");
    click("search");
    check(!requests.length && /sensitive/i.test(get("search-status").textContent) &&
      get("keywords").hidden && !get("export-warning").hidden, "Sensitive title blocks search and warns before export");
    type("title", title);
    check(requests.length === 0, "No requests while editing or reloading");
    click("search");
    const link = await until(() => get("results").querySelector("a"));
    const request = requests[0];
    check(requests.length === 1 && request.origin === "https://api.github.com" &&
      request.searchParams.get("q").includes("repo:example/demo") &&
      !decodeURIComponent(request.href).includes("Private"), "Explicit search omits draft body");
    check(link?.href === issueUrl && /100%/.test(get("results").textContent) &&
      /open/i.test(get("results").textContent), "Search shows link, score and issue state");
    type("title", title + " again");
    check(!get("results").querySelector("a") && requests.length === 1,
      "Changing the title clears stale results without making a request");
    for (const [scenario, expected] of [
      ["empty", /no\b|0 issues|nothing/i],
      ["offline", /connect|network|offline|reach/i],
      ["limited", /rate.limit|too many requests/i]
    ]) {
      response = scenario;
      click("search");
      check(await until(() => expected.test(get("search-status").textContent)),
        "Search feedback · " + scenario);
    }

    click("clear");
    get("clear-dialog").querySelector(".dismiss").click();
    check(get("title").value && get("repo").value, "Cancelling clear leaves drafts untouched");
    click("clear");
    click("confirm-clear");
    check(!get("title").value && !get("description").value, "Clear resets the editor");
    await load();
    check(!get("title").value && !get("description").value && !get("repo").value,
      "Cleared draft and repository stay empty after reload");
    click("type-feature");
    check(!get("description").value, "Clear also removes the feature draft");
    rejectStorage = true;
    type("title", title);
    check(await until(() => get("storage").dataset.state === "error") &&
      get("preview").textContent === title, "Storage failure keeps the editor usable and warns the user");

    rejectStorage = false;
    await load();
    await testModelReview();
  } catch (error) {
    check(false, "Stopped · " + error.message);
  } finally {
    frame?.remove();
    summary.dataset.pass = !failed;
    summary.textContent = passed + " passed, " + failed + " failed";
  }
}
