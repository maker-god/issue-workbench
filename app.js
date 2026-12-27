(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const storageKey = "issue-workbench:v1";
  // Each field has an id, a label key, a row count (0 = single line), and optionally a hint key.
  const templates = {
    bug: [
      ["title", "title", 0, "bugTitle"], ["description", "description", 3],
      ["steps", "steps", 4], ["expected", "expected", 2], ["actual", "actual", 2],
      ["environment", "environment", 0]
    ],
    feature: [
      ["title", "title", 0, "featureTitle"], ["description", "background", 3],
      ["solution", "solution", 4], ["scenario", "scenario", 3],
      ["alternatives", "alternatives", 2]
    ]
  };
  const optional = new Set(["environment", "alternatives"]);
  const touched = new Set();
  let drafts = { bug: {}, feature: {} };
  let lang = "zh", type = "bug", saveState = "auto";
  let markdown = "", showSource = false, warnings = {};
  let saveTimer, toastTimer;
  let request = null, searchState = null;
  let agents, discovery;

  function t(key, ...params) {
    // One missing translation must never stop the editor or draft restoration.
    const pair = globalThis.IssueText?.[key];
    const text = pair?.[lang === "zh" ? 0 : 1] ?? pair?.[0] ?? key;
    return text.replace(/\{(\d+)\}/g, (_, n) => params[n]);
  }
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function announce(text) {
    clearTimeout(toastTimer);
    $("toast").textContent = text;
    toastTimer = setTimeout(() => { $("toast").textContent = ""; }, 3200);
  }

  // Persist only the two drafts and UI preferences, never responses or scan results.
  function restore() {
    let raw;
    try {
      raw = localStorage.getItem(storageKey);
    } catch {
      saveState = "error";
      return;
    }
    if (!raw) return;
    try {
      const saved = JSON.parse(raw);
      if (!saved?.drafts?.bug || !saved.drafts.feature) throw Error();
      lang = saved.lang === "en" ? "en" : "zh";
      type = saved.type === "feature" ? "feature" : "bug";
      for (const [name, fields] of Object.entries(templates)) {
        for (const [id] of fields) {
          const text = saved.drafts[name][id];
          if (typeof text === "string") drafts[name][id] = text;
        }
      }
      if (typeof saved.repo === "string") $("repo").value = saved.repo;
      saveState = "saved";
    } catch {
      saveState = "corrupt";
    }
  }
  function showSaveState() {
    $("storage").dataset.state = saveState === "corrupt" ? "error" : saveState;
    $("save-state").textContent = t(saveState);
  }
  function save() {
    clearTimeout(saveTimer);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ lang, type, repo: $("repo").value, drafts }));
      saveState = "saved";
    } catch {
      saveState = "error";
    }
    showSaveState();
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    if (saveState !== "saving") {
      saveState = "saving";
      showSaveState();
    }
    saveTimer = setTimeout(save, 300);
  }
  function flush() {
    if (saveState === "saving") save();
  }

  function buildEditor() {
    const fields = document.createDocumentFragment();
    for (const [id, key, rows, hint] of templates[type]) {
      const block = el("div", undefined, "field");
      const head = el("div", undefined, "field-head");
      const label = el("label", t(key));
      label.htmlFor = id;
      const required = !optional.has(id);
      const mark = required ? el("span", "*", "star") : el("span", t("optional"), "optional");
      if (required) mark.setAttribute("aria-hidden", "true");
      label.append(mark);
      head.append(label);

      const control = el(rows ? "textarea" : "input");
      control.id = id;
      control.value = drafts[type][id] || "";
      control.required = required;
      control.autocomplete = "off";
      control.spellcheck = false;
      control.placeholder = t(hint || key + "Hint");
      if (rows) control.rows = rows;
      if (id === "title") {
        control.maxLength = 160;
        const count = el("span", "", "field-count");
        count.id = "title-count";
        head.append(count);
      }
      const message = el("span", "", "hint");
      message.id = id + "-hint";
      control.setAttribute("aria-describedby", message.id);
      control.addEventListener("blur", () => {
        touched.add(id);
        updateField(id, key);
      });
      control.addEventListener("input", () => {
        agents?.invalidate();
        drafts[type][id] = control.value;
        if (id === "title") resetSearch();
        refresh();
        scheduleSave();
      });
      block.append(head, control, message);
      fields.append(block);
    }
    $("fields").replaceChildren(fields);
  }

  function updateField(id, key) {
    const control = $(id);
    const invalid = touched.has(id) && control.required && !control.value.trim();
    const message = $(id + "-hint");
    control.setAttribute("aria-invalid", String(invalid));
    message.classList.toggle("warn", !invalid);
    message.textContent = invalid ? t("missingField", t(key)) : warningText(id);
  }
  function missingFields() {
    return templates[type].filter(([id]) => $(id).required && !$(id).value.trim());
  }
  function updateProgress() {
    const total = templates[type].filter(([id]) => $(id).required).length;
    const missing = missingFields().length;
    $("count").textContent = t("count", total - missing, total);
    $("check").setAttribute("aria-label", t("review") + " · " + $("count").textContent);
    $("check").title = t("review");
    $("segments").replaceChildren(...Array.from({ length: total },
      (_, i) => el("span", "", i < total - missing ? "done" : "")));
    $("title-count").textContent = $("title").value.length + " / 160";
    $("required-note").textContent = progressText(missing);
  }
  function progressText(missing) {
    if (!missing) return t("complete");
    return missing === 1 ? t("oneLeft") : t("needed", missing);
  }
  function review() {
    const missing = missingFields();
    for (const [id, key] of missing) {
      touched.add(id);
      updateField(id, key);
    }
    if (missing.length) $(missing[0][0]).focus();
    announce(progressText(missing.length));
  }

  function warningText(id) {
    const keys = warnings[id];
    if (!keys?.length) return "";
    return t("suspect", keys.map(key => t(key)).join(lang === "zh" ? "、" : ", "));
  }
  function scan() {
    let anyText = false;
    const details = document.createDocumentFragment();
    warnings = {};
    for (const [id, key] of [...templates[type], ["repo", "repo"]]) {
      const text = $(id).value;
      if (!text.trim()) continue;
      anyText = true;
      const flags = IssuePrivacy.scan(text);
      if (flags.length) {
        warnings[id] = flags;
        const link = el("a", t(key));
        link.href = "#" + id;
        const row = el("p");
        row.append(link, " · ", warningText(id));
        details.append(row);
      }
    }
    const state = details.childElementCount ? "warn" : anyText ? "clean" : "idle";
    $("privacy-details").replaceChildren(details);
    $("export-warning").hidden = !Object.keys(warnings).some(id => id !== "repo");
    $("privacy-state").className = state;
    if ($("privacy-state").textContent !== t(state)) $("privacy-state").textContent = t(state);
    const words = IssueSearch.keywords($("title").value);
    const blocked = warnings.title || warnings.repo;
    $("keywords").hidden = blocked ? searchState?.code === "searchBlocked" : !words.length;
    $("keywords").classList.toggle("warn", Boolean(blocked));
    $("keywords").textContent = blocked ? t("searchBlocked") : t("keywords", words.join(" · "));
  }

  function displayPreview() {
    $("toggle-source").setAttribute("aria-pressed", String(showSource));
    $("preview").hidden = !markdown || showSource;
    $("source").hidden = !markdown || !showSource;
    $("empty").hidden = Boolean(markdown);
  }
  function refresh() {
    scan();
    updateProgress();
    for (const [id, key] of templates[type]) updateField(id, key);
    const sections = templates[type].slice(1).map(([id, key]) => ({ label: t(key), text: $(id).value }));
    markdown = IssueMarkdown.compose($("title").value, sections);
    $("source").textContent = markdown;
    IssueMarkdown.render($("preview"), markdown);
    displayPreview();
  }

  function applyLanguage() {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = t("heading") + " · Issue Workbench";
    for (const node of document.querySelectorAll("[data-i18n]")) {
      node.textContent = t(node.dataset.i18n);
    }
    for (const locale of ["zh", "en"]) $("lang-" + locale).setAttribute("aria-pressed", String(locale === lang));
    for (const name of Object.keys(templates)) $("type-" + name).setAttribute("aria-pressed", String(name === type));
    $("templates").setAttribute("aria-label", t("template"));
    setRepoHint();
    $("toast").textContent = "";
    showSaveState();
    buildEditor();
    refresh();
    showResults();
    agents?.paint();
    discovery?.translate();
  }

  function canExport() {
    if (markdown) return true;
    review();
    announce(t("noContent"));
    return false;
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      announce(t("copied"));
    } catch {
      $("manual-text").value = text;
      $("manual-dialog").showModal();
      $("manual-text").select();
    }
  }
  function download() {
    if (!canExport()) return;
    const link = el("a");
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    link.href = url;
    link.download = "issue-" + type + ".md";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(t("downloaded"));
  }

  function resetSearch() {
    request?.abort();
    request = null;
    searchState = null;
    showResults();
  }
  function showResults() {
    const status = $("search-status");
    const box = $("results");
    box.replaceChildren();
    status.textContent = "";
    status.className = "";
    $("search").disabled = Boolean(request);
    $("repo").setAttribute("aria-invalid", String(searchState?.code === "repoInvalid"));
    if (!searchState) return;
    const { code, retryAt, total, incomplete, staleResults } = searchState;
    const items = code ? staleResults : searchState.items;
    if (code) {
      status.classList.toggle("error", code !== "loading");
      status.textContent = t(code);
      const hint = IssueSearch.retryHint(t, code, retryAt, document.documentElement.lang);
      if (hint) status.append(" ", hint);
      if (!items?.length || code === "loading") return;
      status.append(" ", t("staleResults"));
    } else {
      status.textContent = items.length ? t("found", total, items.length) :
        t(incomplete ? "issueNoUsable" : "none");
      if (incomplete && items.length) status.append(" ", t("partial"));
      if (!items.length) return;
    }
    const list = el("ol");
    for (const item of items) {
      const row = el("li");
      const link = el("a", "#" + item.number + " " + item.title);
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(" ↗");
      const meta = el("div", undefined, "meta");
      meta.append(el("span", t(item.state), item.state), t("similarity", item.score));
      row.append(link, meta);
      list.append(row);
    }
    box.append(el("p", t("ranking")), list);
  }
  async function search() {
    if (request) return;
    const title = $("title").value;
    const repo = $("repo").value.trim();
    // Check current values again at the only point where data can leave the app.
    const blocked = IssuePrivacy.scan(title).length || IssuePrivacy.scan(repo).length;
    const error = blocked ? "searchBlocked" : !IssueSearch.validRepo(repo) ? "repoInvalid" :
      !IssueSearch.keywords(title).length ? "invalid" : null;
    if (error) {
      searchState = { code: error };
      if (blocked) $("keywords").hidden = true;
      showResults();
      if (error === "repoInvalid") $("repo").focus();
      if (error === "invalid") {
        touched.add("title");
        updateField("title", "title");
        $("title").focus();
      }
      return;
    }

    const current = new AbortController();
    request = current;
    const timer = setTimeout(() => current.abort(), 15000);
    // Repeated failures may still show the last matching links. Keep these
    // separate from items so an optional new review never uses stale matches.
    const staleResults = searchState?.repo === repo && searchState.title === title
      ? searchState.items || searchState.staleResults : undefined;
    searchState = { code: "loading", repo, title, staleResults };
    showResults();
    try {
      const result = await IssueSearch.search(repo, title, { signal: current.signal });
      if (request === current) searchState = { repo, title, ...result };
    } catch (err) {
      if (request === current) {
        searchState = { repo, title, staleResults,
          code: current.signal.aborted ? "timeout" : err.code || "network", retryAt: err.retryAt };
      }
    } finally {
      clearTimeout(timer);
      if (request === current) {
        request = null;
        showResults();
      }
    }
  }

  function clearDrafts() {
    clearTimeout(saveTimer);
    agents?.reset();
    const clearedTemplates = discovery?.clear() !== false;
    resetSearch();
    touched.clear();
    drafts = { bug: {}, feature: {} };
    $("repo").value = "";
    $("manual-text").value = "";
    showSource = false;
    try {
      localStorage.removeItem(storageKey);
      saveState = "auto";
    } catch {
      saveState = "error";
    }
    $("clear-dialog").close();
    applyLanguage();
    announce(t(saveState === "auto" && clearedTemplates ? "cleared" : "clearFailed"));
    $("title").focus();
  }

  const narrow = window.matchMedia("(max-width: 460px)");
  function setRepoHint() {
    $("repo").placeholder = narrow.matches ? "owner/repo" : t("repoHint");
  }
  narrow.addEventListener("change", setRepoHint);
  for (const locale of ["zh", "en"]) {
    $("lang-" + locale).addEventListener("click", () => {
      if (lang === locale) return;
      lang = locale;
      applyLanguage();
      save();
    });
  }
  for (const name of Object.keys(templates)) {
    $("type-" + name).addEventListener("click", () => {
      if (type === name) return;
      agents?.invalidate();
      type = name;
      touched.clear();
      resetSearch();
      applyLanguage();
      save();
    });
  }
  $("repo").addEventListener("input", () => {
    agents?.invalidate();
    resetSearch();
    scan();
    scheduleSave();
  });
  $("search").addEventListener("click", search);
  $("toggle-source").addEventListener("click", () => {
    showSource = !showSource;
    displayPreview();
  });
  $("copy").addEventListener("click", () => { if (canExport()) copyText(markdown); });
  $("download").addEventListener("click", download);
  $("check").addEventListener("click", review);
  $("review").addEventListener("click", review);
  $("clear").addEventListener("click", () => $("clear-dialog").showModal());
  $("confirm-clear").addEventListener("click", clearDrafts);
  $("about").addEventListener("click", () => $("info-dialog").showModal());
  $("manual-dialog").addEventListener("close", () => { $("manual-text").value = ""; });
  document.querySelectorAll(".dismiss").forEach(btn => btn.addEventListener("click", () => btn.closest("dialog").close()));
  window.addEventListener("pagehide", () => {
    flush();
    if (!request) return;
    request.abort();
    request = null;
    searchState.code = "requestCancelled";
    showResults();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush();
  });

  restore();
  applyLanguage();
  // Read only the active template and already fetched public matches. The
  // optional reviewer has no write access to the draft or the GitHub search.
  agents = globalThis.IssueAgents?.attach({
    t, el,
    getDraft: () => ({
      lang, type,
      fields: templates[type].map(([id, key]) => ({
        id, label: t(key), required: $(id).required, value: $(id).value
      })),
      candidates: searchState?.items || []
    })
  });
  if (!agents || !globalThis.IssueModels) $("review-setup").disabled = true;

  // Keep the existing draft schema. Discovery state and template answers only
  // live in this document, with one explicit route to set the editor's repo.
  discovery = globalThis.IssueDiscovery?.attach({
    el, t, announce, copyText,
    hasDraft: Boolean($("repo").value) ||
      Object.values(drafts).some(draft => Object.values(draft).some(Boolean)),
    chooseRepo(name) {
      if ($("repo").value !== name) {
        $("repo").value = name;
        $("repo").dispatchEvent(new Event("input", { bubbles: true }));
      }
      announce(t("repoChosen", name));
    }
  });
})();
