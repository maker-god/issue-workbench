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
  let clipboard, download, blob, frame, app, response, rejectClipboard, rejectStorage, rejectRemoval;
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
        removeItem: key => {
          if (rejectRemoval && store === session) throw new Error("Blocked");
          store.delete(key);
        }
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
    app.fetch = fetchMock;
    type("title", draftTitle);
    response = "ok";
    click("search");
    await until(() => get("results").querySelector("a"));
    response = "offline";
    click("search");
    await until(() => !get("search").disabled);
    const beforePreview = requests.length;
    prepare("");
    check(get("results").querySelector("a") && !get("payload").textContent.includes(title) &&
      get("payload").textContent.includes(draftTitle) && requests.length === beforePreview,
      "Previously cached issues are visible after failure but excluded from new model previews");
    get("agent-confirm").querySelector(".dismiss").click();
    click("clear");
    click("confirm-clear");
    check(!get("api-key").value && !get("title").value, "Clear also erases the in-memory model key");
    app.fetch = fetchMock;
  }

  async function testDiscovery() {
    // Lay out the fixture off screen with a phone-sized viewport. A hidden
    // iframe alone cannot reveal horizontal overflow after a real response.
    frame.style.cssText = "position:fixed;left:-2000px;top:0;width:320px;height:700px;border:0;visibility:hidden";
    frame.hidden = false;
    const fitsPhone = () => {
      const doc = app.document.documentElement;
      return doc.clientWidth > 0 && doc.clientWidth <= 320 && doc.scrollWidth <= doc.clientWidth;
    };
    const repo = "sample/notes";
    const home = "https://github.com/" + repo;
    const directory = ".github/ISSUE_TEMPLATE";
    const contents = "/repos/" + repo + "/contents/" + directory;
    const draft = "Original draft stays local";
    const files = {
      "options.yaml": `name: Environment
description: Please choose
body:
  - type: markdown
    attributes:
      value: "<img src=ignored>"
  - type: dropdown
    attributes:
      label: Browser
      options: [Firefox, Chrome]
    validations: { required: true }
  - type: dropdown
    attributes:
      label: Platforms
      multiple: true
      options: [Mobile, Desktop]
    validations: { required: true }`,
      "report.yml": String.raw`name: "\U0001F331 Field guide"
description: Report a problem
labels: garden, notes
body:
  - type: input
    attributes:
      label: Example version
    validations:
      required: true
  - type: checkboxes
    attributes:
      label: Checklist
      options:
        - label: Optional choice
        - label: Required choice
          required: true`,
      "format.yml": "name: Format\nbody:\n  - type: textarea\n    attributes:\n      label: Notes\n      render: true\n    validations: { required: true }",
      "unknown.yml": "name: Other\ndescription: Other form\nbody:\n  - type: unknown-control",
      "notes.md": "## Required steps\n\n<b>Plain text only</b>"
    };
    // Make the name the only difference. An invalid Unicode scalar must
    // disable checks for the entire file, even with an otherwise valid body.
    files["unsupported.yml"] = files["report.yml"].replace("0001F331", "00110000");
    files["optional.yml"] = files["report.yml"].replaceAll("required: true", "required: false");
    const entry = name => ({ type: "file", name, path: directory + "/" + name });
    const calls = [];
    let scenario = "ok";
    let finishLater;
    app.fetch = async (input, options) => {
      const url = new URL(input);
      calls.push({ url, options });
      if (scenario === "defer") return new Promise(resolve => { finishLater = resolve; });
      if (scenario === "absent") return new Response(null, { status: 404 });
      if (scenario === "no-files") return Response.json([]);
      if (scenario === "network") throw new app.TypeError("Offline");
      if (scenario === "limited") return new Response(null, { status: 429 });
      if (scenario === "retry") return new Response(null, { status: 429, headers: { "Retry-After": "90" } });
      if (url.pathname === "/search/repositories") {
        const items = scenario === "empty" ? [] : [{
          full_name: repo, html_url: home, private: false, visibility: "public",
          description: "<b data-fixture>Local notes</b>", language: "JavaScript", archived: false,
          stargazers_count: scenario === "refreshed" ? 654 : 321, updated_at: "2025-05-06T00:00:00Z"
        }];
        return Response.json({ total_count: items.length, incomplete_results: false, items });
      }
      if (url.pathname === contents) return Response.json(Object.keys(files).map(entry));
      const name = url.pathname.split("/").pop();
      if (url.pathname === contents + "/" + name && Object.hasOwn(files, name)) {
        return Response.json({
          ...entry(name), encoding: "base64", size: files[name].length, content: btoa(files[name])
        });
      }
      return new Response(null, { status: 404 });
    };
    const select = (id, value) => {
      type(id, value);
      get(id).dispatchEvent(new app.Event("change", { bubbles: true }));
    };
    const visible = id => !get(id).closest("[hidden]");
    const results = get("repo-results");
    click("lang-en");
    click("nav-write");
    type("title", title);
    type("description", draft);
    click("nav-discover");
    get("repo-examples").querySelector("button").click();
    check(get("repo-keyword").value.trim() && !calls.length, "Examples fill the query without searching");
    type("repo-keyword", "contact reader@example.invalid");
    click("find-repos");
    check(!calls.length && get("repo-status").textContent.trim(),
      "An email in the repository search box is flagged before any request");
    type("repo-keyword", "notes");
    select("repo-language", "JavaScript");
    select("repo-sort", "stars");
    check(!calls.length, "Changing repository filters and tabs sends nothing");
    for (const [mode, expected] of [
      ["empty", /\bno\b|0 repositories|nothing/i],
      ["network", /connect|network|offline|reach/i], ["limited", /rate.limit|too many requests/i]
    ]) {
      scenario = mode;
      click("find-repos");
      check(await until(() => !get("find-repos").disabled && expected.test(get("repo-status").textContent)) &&
        !results.querySelector("a"), "Repository search feedback · " + mode);
    }
    scenario = "ok";
    click("find-repos");
    await until(() => results.querySelector("a"));
    const query = calls.at(-1)?.url.searchParams;
    check(calls.length === 4 && query.get("q")?.includes("notes") &&
      query.get("q").includes("language:JavaScript") && query.get("sort") === "stars",
      "Repository search sends the selected query and filters only on demand");
    const links = [...results.querySelectorAll("a")];
    check(["", "/issues", "/pulls", "/releases"].every(suffix =>
      links.some(link => link.href === home + suffix)) &&
      links.every(link => link.target === "_blank" && link.relList.contains("noreferrer")),
      "Repository, Issues, PRs and Releases have explicit GitHub links");
    check([repo, "Local notes", "JavaScript", "321", "2025"].every(value => results.textContent.includes(value)) &&
      !results.querySelector("[data-fixture]"), "Metadata is displayed and repository HTML stays inert");
    check(fitsPhone(), "Repository result cards fit a narrow phone");
    results.querySelector('[data-action="write"]').click();
    check(visible("title") && get("repo").value === repo && get("description").value === draft &&
      calls.length === 4, "Using a repository preserves the editor and does not search issues");
    click("nav-discover");
    results.querySelector('[data-action="templates"]').click();
    check(visible("template-repo") && get("template-repo").value === repo && calls.length === 4,
      "Selecting a repository does not fetch its templates");
    async function requestTemplate(button, path) {
      const before = calls.length;
      click(button);
      return await until(() => !get(button).disabled && calls.length === before + 1 &&
        calls.at(-1).url.pathname === path);
    }
    const listTemplates = () => requestTemplate("list-templates", contents);
    const readTemplate = () => requestTemplate("read-template", contents + "/" + get("template-file").value);
    const replacing = () => get("template-replace-dialog").open;
    const wouldWarnOnLeave = () => !app.dispatchEvent(new app.Event("beforeunload", { cancelable: true }));
    check(await listTemplates() && get("template-file").querySelector('option[value="report.yml"]'),
      "Listing templates fetches only the directory");
    const beforeSelect = calls.length;
    select("template-file", "report.yml");
    check(calls.length === beforeSelect, "Selecting a filename does not read it");
    const form = get("template-form");
    check(await readTemplate() && form.querySelectorAll('input[type="checkbox"]').length === 2 &&
      get("form-name").textContent === "🌱 Field guide", "A YAML Unicode escape renders in the form name");
    check(fitsPhone(), "Template form and source fit a narrow phone");
    click("check-template");
    const status = () => get("template-check-status").textContent;
    check(/missing/i.test(status()), "Empty required template fields are reported");
    const version = () => form.querySelector('input[type="text"]')?.value;
    const boxes = () => form.querySelectorAll('input[type="checkbox"]');
    type(form.querySelector('input[type="text"]').id, "Version one");
    boxes()[0].click();
    click("check-template");
    check(/missing/i.test(status()), "An optional checkbox cannot replace a required one");
    const partial = () => version() === "Version one" && boxes()[0]?.checked && !boxes()[1]?.checked &&
      boxes()[1]?.getAttribute("aria-invalid") === "true" && /missing/i.test(status());
    check(await listTemplates() && get("template-file").value === "report.yml" && partial() && !replacing(),
      "Relisting keeps a partial answer, selected file and required warning");
    check(wouldWarnOnLeave(), "Unsaved template edits request the browser's leave warning");
    for (const [mode, expected] of [
      ["retry", /try again after .*\d+:\d+/i], ["limited", /minute/i], ["network", /network|connect/i]
    ]) {
      scenario = mode;
      check(await listTemplates() && get("template-file").value === "report.yml" &&
        !get("read-template").disabled && partial() && expected.test(get("template-status").textContent),
        "A failed template refresh explains retry timing and keeps the selection and edits · " + mode);
    }
    check(await readTemplate() && partial() && !replacing() &&
      /network|connect/i.test(get("template-status").textContent),
      "A failed read cannot discard edits");
    scenario = "ok";
    boxes()[1].click();
    click("check-template");
    const complete = () => /complete/i.test(status()) && !/missing|incomplete/i.test(status());
    const reportKept = () => visible("template-form") && version() === "Version one" &&
      boxes()[0]?.checked && boxes()[1]?.checked && complete() &&
      get("template-location").textContent.includes("report.yml") &&
      get("template-source").textContent === files["report.yml"];
    check(complete() && /accuracy/i.test(status()), "Completion explicitly leaves accuracy to the user");
    check(await readTemplate() && !replacing() && reportKept(),
      "Rereading the same file preserves answers and check state without prompting");
    const beforeLanguage = calls.length;
    click("lang-zh");
    check(visible("template-form") && version() === "Version one" && calls.length === beforeLanguage,
      "Changing language keeps template answers local");
    click("lang-en");
    const original = files["report.yml"];
    files["report.yml"] += "\n# Revision";
    check(await readTemplate() && replacing() && version() === "Version one" &&
      get("template-source").textContent === original, "New content at the same path needs confirmation");
    click("keep-template");
    files["report.yml"] = original;
    check(await until(() => !replacing()) && reportKept(), "Keeping the old revision preserves its source and answers");
    for (const name of ["unsupported.yml", "unknown.yml", "notes.md"]) {
      select("template-file", name);
      if (name === "unsupported.yml") {
        check(reportKept() && await readTemplate() && replacing() && reportKept() && fitsPhone(),
          "Switching files keeps the displayed answers until replacement is confirmed");
        click("replace-template");
      } else {
        check(await readTemplate() && !replacing(), "Switching from a read-only template needs no confirmation");
      }
      check(await until(() => get("template-source").textContent === files[name]) &&
        !visible("check-template") && !get("template-source").querySelector("b") && !status() &&
        (name === "notes.md" ? /manual|markdown/i : /no required.field check/i).test(get("template-status").textContent),
        "Raw template is shown without guessing requirements · " + name);
      if (name === "unsupported.yml") {
        check(!wouldWarnOnLeave(), "Confirmed replacement releases the leave warning");
        click("lang-zh");
        check(/未执行必填项检查/.test(get("template-status").textContent) && !visible("check-template"),
          "Chinese fallback explicitly reports no required-field check");
        check(await listTemplates() && /未执行必填项检查/.test(get("template-location").textContent) &&
          !visible("check-template") && !status(), "Listing again cannot hide the active file's unsupported warning");
        click("lang-en");
      }
    }
    select("template-file", "format.yml");
    check(await readTemplate() && visible("form-render-note") && /boolean render/.test(get("form-render-note").textContent),
      "Nonstandard formatting is disclosed separately from validation");
    click("check-template");
    check(/missing/i.test(status()), "A boolean display hint does not suppress a requirement");
    select("template-file", "optional.yml");
    check(await readTemplate() && visible("check-template"), "An optional-only form can be inspected");
    click("check-template");
    check(/no explicit required/i.test(status()) && !complete(),
      "A form without supported requirements does not report success");
    select("template-file", "options.yaml");
    check(await readTemplate() && form.querySelector("select") && !form.querySelector("img"),
      "Dropdown YAML renders instructions as text, without loading images");
    click("check-template");
    const dropdown = form.querySelector("select");
    scenario = "defer";
    select("template-file", "report.yml");
    click("read-template");
    dropdown.value = "Firefox";
    dropdown.dispatchEvent(new app.Event("input"));
    finishLater(Response.json({ ...entry("report.yml"), encoding: "base64", content: btoa(files["report.yml"]) }));
    check(await until(replacing) && dropdown.value === "Firefox",
      "An edit made during a read also requires replacement confirmation");
    get("template-replace-dialog").dispatchEvent(new app.Event("cancel", { cancelable: true }));
    check(!replacing() && form.querySelector("select")?.value === "Firefox",
      "Cancelling the dialog keeps edits made during a read");
    select("template-file", "options.yaml");
    check(/missing/i.test(status()), "Multi-select still requires an answer after the single choice");
    form.querySelector("input[type=checkbox]").click();
    click("check-template");
    click("copy-template");
    check(complete() && await until(() => clipboard.includes("Firefox") && clipboard.includes("Mobile")),
      "Completed template answers can be copied separately");
    const optionsKept = () => visible("check-template") && complete() &&
      form.querySelector("select")?.value === "Firefox" && form.querySelector("input[type=checkbox]")?.checked &&
      get("template-source").textContent === files["options.yaml"];
    const countBefore = calls.length;
    scenario = "defer";
    click("read-template");
    const delayedRead = calls.at(-1);
    select("template-file", "notes.md");
    finishLater(Response.json({ ...entry("options.yaml"), encoding: "base64", content: btoa(files["report.yml"]) }));
    await new Promise(resolve => setTimeout(resolve, 0));
    check(delayedRead.options.signal.aborted && calls.length === countBefore + 1 && optionsKept() && !replacing(),
      "Changing files cancels a stale response without disturbing the active form");
    for (const [mode, expected] of [
      ["no-files", /no readable/i], ["absent", /not found/i], ["network", /network|connect/i], ["limited", /rate.limit/i]
    ]) {
      scenario = mode;
      check(await listTemplates() && expected.test(get("template-status").textContent) &&
        get("read-template").disabled && optionsKept(), "Listing feedback preserves the active form · " + mode);
    }
    const beforeRepo = calls.length;
    type("template-repo", "example/another");
    check(calls.length === beforeRepo && optionsKept() && get("template-location").textContent.includes(repo),
      "Editing a repository name keeps the previous form tied to its original repository");
    check(calls.every(({ url, options }) =>
      url.origin === "https://api.github.com" && options.method === "GET" &&
      !options.body && !new Headers(options.headers).has("Authorization") &&
      options.credentials === "omit" && options.referrerPolicy === "no-referrer" &&
      !/original|draft|modal|version|firefox|mobile/i.test(decodeURIComponent(url.href))),
      "Discovery and templates send no credentials, draft text or form answers");
    check(![...storage.values(), ...session.values()].some(value => value.includes("Version one")),
      "Template answers stay out of draft and session storage");
    click("nav-discover");
    const repoStatus = () => get("repo-status").textContent;
    async function refreshProjects(mode) {
      scenario = mode;
      const before = calls.length;
      click("find-repos");
      return await until(() => !get("find-repos").disabled && calls.length === before + 1);
    }
    check(await refreshProjects("network") && /network|connect/i.test(repoStatus()) &&
      /previous results/i.test(repoStatus()) && results.textContent.includes("321"),
      "A failed refresh labels the previous project results");
    check(await refreshProjects("refreshed") && results.textContent.includes("654") &&
      !/previous results/i.test(repoStatus()), "A successful refresh replaces stale project results");
    scenario = "defer";
    click("find-repos");
    const pending = calls.at(-1);
    const beforeOnline = calls.length;
    app.dispatchEvent(new app.Event("pagehide"));
    finishLater(Response.json({ total_count: 0, items: [] }));
    app.dispatchEvent(new app.Event("online"));
    await new Promise(resolve => setTimeout(resolve, 0));
    check(pending.options.signal.aborted && !get("find-repos").disabled && /cancelled/i.test(repoStatus()) &&
      results.textContent.includes("654") && calls.length === beforeOnline,
      "Page hide cancels a project refresh and reconnecting does not retry it");
    type("repo-keyword", "editor");
    check(!results.childElementCount && !repoStatus() && calls.length === beforeOnline,
      "A new query immediately clears the old projects without fetching");
    check(await refreshProjects("ok") && results.textContent.includes(repo), "Manual project search resumes normally");
    scenario = "defer";
    click("find-repos");
    const delayedSearch = calls.at(-1);
    select("repo-sort", "updated");
    finishLater(Response.json({ total_count: 0, items: [] }));
    await new Promise(resolve => setTimeout(resolve, 0));
    check(delayedSearch.options.signal.aborted && !get("repo-status").textContent &&
      !results.childElementCount, "Changing filters discards pending repository results");
    click("nav-write");
    check(get("title").value === title && get("description").value === draft &&
      !get("source").textContent.includes("Version one"), "Template checks never rewrite the issue draft");
    app.fetch = fetchMock;
  }

  async function testBackup(load) {
    frame.style.cssText = "position:fixed;left:-2000px;top:0;width:320px;height:700px;border:0;visibility:hidden";
    frame.hidden = false;
    const key = "issue-workbench:template-tab:v1";
    const source = [
      "name: Sample", "body:", "- type: textarea", "  attributes:", "    label: Note",
      "  validations: { required: true }", "- type: checkboxes", "  attributes:", "    label: Review",
      "    options:", "      - label: Seen", "        required: true",
      "- type: dropdown", "  attributes:", "    label: Routes", "    multiple: true",
      '    options: ["East, West", South]'
    ].join("\n");
    const item = { type: "file", name: "memo.yaml", path: ".github/ISSUE_TEMPLATE/memo.yaml" };
    const note = () => get("template-form").querySelector("textarea");
    const boxes = () => get("template-form").querySelectorAll("input[type=checkbox]");
    const before = requests.length;
    let calls = 0;
    app.fetch = async () => Response.json(++calls === 1 ? [item] :
      { ...item, encoding: "base64", content: btoa(source), size: source.length });
    click("lang-en");
    type("template-repo", "sample/notes");
    click("list-templates");
    await until(() => !get("template-file").disabled);
    get("template-file").value = item.name;
    get("template-file").dispatchEvent(new app.Event("change"));
    click("read-template");
    await until(note);
    type(note().id, "reader@example.invalid");
    click("backup-template");
    check(get("backup-dialog").clientWidth > 0 && get("backup-dialog").scrollWidth <= get("backup-dialog").clientWidth &&
      app.document.documentElement.scrollWidth <= 320, "Consent and backup controls fit a narrow screen");
    check(get("backup-dialog").open && !get("backup-sensitive").hidden &&
      /plain text/i.test(get("backup-notice").textContent) && !session.has(key),
      "Backup consent describes storage and flags sensitive text before any write");
    get("backup-dialog").querySelector(".dismiss").click();
    check(!session.has(key), "Cancelling the backup writes nothing");
    type(note().id, "Trial note");
    boxes()[0].click();
    boxes()[1].click();
    click("backup-template");
    click("confirm-backup");
    const saved = session.get(key);
    check(saved?.includes("Trial note") && !saved.includes("Original draft") &&
      !saved.includes(mockKey) && ![...storage.values()].some(v => v.includes("Trial note")),
      "Only the selected form snapshot enters tab storage");
    type(note().id, "Newer note");
    check(saved === session.get(key), "Later edits never update a manual backup");
    rejectStorage = true;
    click("backup-template");
    click("confirm-backup");
    rejectStorage = false;
    check(saved === session.get(key) && note().value === "Newer note" &&
      get("backup-status").classList.contains("error"), "Quota failure preserves both edits and the previous backup");
    click("restore-template");
    check(get("template-replace-dialog").open && note().value === "Newer note",
      "Restoring over active edits also requires consent");
    click("keep-template");
    for (const corrupt of ["{", "x".repeat(524289), saved.replace("memo.yaml", "../memo.yaml"),
      saved.replace("textarea", "unknown"), saved.replace("[0]", "[9]")]) {
      session.set(key, corrupt);
      click("restore-template");
      check(!get("template-replace-dialog").open && note().value === "Newer note" &&
        /damaged/i.test(get("backup-status").textContent), "Invalid snapshot cannot overwrite an answer");
    }
    session.set(key, saved);
    await load();
    click("nav-templates");
    check(!get("template-backup").hidden && !note() && !get("template-source").textContent,
      "Reload offers a backup without displaying private answers");
    click("restore-template");
    check(note()?.value === "Trial note" && boxes()[0].checked && boxes()[1].checked &&
      !boxes()[2].checked && !get("template-check-status").textContent &&
      /unverified/i.test(get("template-location").textContent), "Offline restore rebuilds answers without restoring an old pass");
    click("check-template");
    check(/complete/i.test(get("template-check-status").textContent) &&
      requests.length === before && calls === 2, "Restored answers can be checked without a request");
    type(note().id, "Uncommitted");
    click("restore-template");
    click("replace-template");
    check(note().value === "Trial note" && !get("template-check-status").textContent,
      "Confirming replacement restores the saved version and requires a new check");
    click("lang-zh");
    check(get("template-location").textContent.includes("本地备份"), "Chinese labels identify the offline version");
    rejectRemoval = true;
    click("delete-backup");
    click("confirm-backup");
    rejectRemoval = false;
    check(session.has(key) && get("backup-status").classList.contains("error"),
      "Denied removal is reported without claiming success");
    click("delete-backup");
    click("confirm-backup");
    check(!session.has(key) && note().value === "Trial note" && get("template-backup").hidden,
      "Deleting the backup leaves the live form intact");
    click("backup-template");
    click("confirm-backup");
    click("nav-write");
    click("clear");
    click("confirm-clear");
    check(!session.has(key) && !note() && get("template-backup").hidden,
      "Confirmed Clear drafts also removes the manual template backup");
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
    click("nav-write");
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
    const issueStatus = () => get("search-status").textContent;
    const hasIssue = () => get("results").querySelector("a")?.href === issueUrl;
    async function refreshIssues(mode) {
      const before = requests.length;
      response = mode;
      click("search");
      return await until(() => !get("search").disabled && requests.length === before + 1);
    }
    check(await refreshIssues("ok") && hasIssue(), "An explicit retry recovers issue search");
    check(await refreshIssues("offline") && hasIssue() && /previous results/i.test(issueStatus()) &&
      /network|connect/i.test(issueStatus()), "A failed refresh labels the previous issue results");
    check(await refreshIssues("limited") && hasIssue() && /previous results/i.test(issueStatus()) &&
      /minute/i.test(issueStatus()), "Rate limits without a retry time keep issues and advise waiting");
    check(await refreshIssues("ok") && hasIssue() && !/previous results/i.test(issueStatus()),
      "A successful issue refresh clears the stale warning");
    let issueSignal, finishIssues;
    app.fetch = (url, options) => new Promise(resolve => {
      requests.push(new URL(url));
      issueSignal = options.signal;
      finishIssues = resolve;
    });
    click("search");
    const beforeOnline = requests.length;
    app.dispatchEvent(new app.Event("pagehide"));
    finishIssues(Response.json({ total_count: 0, items: [] }));
    app.fetch = fetchMock;
    app.dispatchEvent(new app.Event("online"));
    await new Promise(resolve => setTimeout(resolve, 0));
    check(issueSignal.aborted && !get("search").disabled && /cancelled/i.test(issueStatus()) &&
      hasIssue() && requests.length === beforeOnline, "Page hide cancels issue search without an automatic retry");

    click("clear");
    get("clear-dialog").querySelector(".dismiss").click();
    check(get("title").value && get("repo").value, "Cancelling clear leaves drafts untouched");
    click("clear");
    click("confirm-clear");
    check(!get("title").value && !get("description").value, "Clear resets the editor");
    await load();
    check(!get("title").value && !get("description").value && !get("repo").value,
      "Cleared draft and repository stay empty after reload");
    click("nav-write");
    click("type-feature");
    check(!get("description").value, "Clear also removes the feature draft");
    rejectStorage = true;
    type("title", title);
    check(await until(() => get("storage").dataset.state === "error") &&
      get("preview").textContent === title, "Storage failure keeps the editor usable and warns the user");

    rejectStorage = false;
    await load();
    click("nav-write");
    await testModelReview();
    const beforeLoad = requests.length;
    await load();
    check(requests.length === beforeLoad && !get("repo-keyword").closest("[hidden]"),
      "Fresh start shows discovery without requesting repositories");
    await testDiscovery();
    await load();
    check(get("description").value === "Original draft stays local" && get("repo").value === "sample/notes" &&
      !get("title").closest("[hidden]") && requests.length === beforeLoad,
      "Reload returns to the saved editor without refreshing remote data");
    click("nav-templates");
    check(!get("template-form").childElementCount && !get("template-source").textContent &&
      !get("template-check-status").textContent && requests.length === beforeLoad,
      "Reload does not restore or refetch temporary template answers");
    await testBackup(load);
  } catch (error) {
    check(false, "Stopped · " + error.message);
  } finally {
    frame?.remove();
    summary.dataset.pass = !failed;
    summary.textContent = passed + " passed, " + failed + " failed";
  }
}
