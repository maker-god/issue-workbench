// The two public lookups share a read-only transport. Editing, navigation,
// example buttons, language changes and file selection never start a request.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const svgNS = "http://www.w3.org/2000/svg";
  const headings = { discover: "discoverHeading", templates: "templateHeading", write: "heading" };

  function icon(name) {
    const svg = document.createElementNS(svgNS, "svg");
    const use = document.createElementNS(svgNS, "use");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", "#i-" + name);
    svg.append(use);
    return svg;
  }

  function attach({ el, t, announce, copyText, hasDraft, chooseRepo }) {
    let page = hasDraft ? "write" : "discover";
    let projects = [], template = null, displayed = null, pendingTemplate = null;
    const keyword = $("repo-keyword");
    const repo = $("template-repo");
    const file = $("template-file");
    const replacement = $("template-replace-dialog");
    const search = { status: $("repo-status") };
    const library = { status: $("template-status") };
    const backup = { status: $("backup-status") };
    const backupKey = "issue-workbench:template-tab:v1";
    const backupLimit = 512 * 1024;
    let deletingBackup = false;

    function paintMessage(channel) {
      const { message, status } = channel;
      status.textContent = message ? t(message.key, ...message.args) : "";
      status.classList.toggle("error", Boolean(message?.error));
      if (message?.partial) status.append(" ", t("partial"));
      const hint = message && IssueSearch.retryHint(t, message.key, message.retryAt, document.documentElement.lang);
      if (hint) status.append(" ", hint);
      if (channel === search && message?.error && projects.length) status.append(" ", t("staleResults"));
      if (channel === library && displayed) {
        const { name, filename, notice } = displayed;
        const location = $("template-location");
        location.textContent = t("templateCurrent", name, filename);
        if (displayed.restored) location.append(" · ", t("backupVersion"));
        // A directory or request message must not hide an unsupported-file warning.
        if (!template && notice !== message?.key) location.append(" · ", t(notice));
      }
    }
    function message(channel, key, { args = [], error = false, partial = false, retryAt } = {}) {
      channel.message = key ? { key, args, error, partial, retryAt } : null;
      paintMessage(channel);
    }
    function buttons() {
      $("find-repos").disabled = Boolean(search.request);
      $("list-templates").disabled = Boolean(library.request);
      $("read-template").disabled = Boolean(library.request) || !file.value;
      $("restore-template").disabled = $("backup-template").disabled = Boolean(library.request);
    }
    function abort(channel) {
      channel.request?.abort();
      channel.request = null;
      buttons();
    }
    async function load(channel, pending, fetchData, display) {
      if (channel.request) return;
      const request = new AbortController();
      channel.request = request;
      buttons();
      message(channel, pending);
      const timer = setTimeout(() => request.abort(), 15000);
      try {
        const data = await fetchData(request.signal);
        if (channel.request === request && !request.signal.aborted) display(data);
      } catch (err) {
        if (channel.request !== request) return;
        const map = { missing: channel === library ? "templateMissing" : "repoQueryRejected",
          invalid: channel === library ? "repoInvalid" : "repoQueryInvalid",
          unsupported: "templateEncoding", tooLarge: "templateTooLarge", rate: "rate", network: "network" };
        const key = request.signal.aborted ? "timeout" : map[err.code] || "api";
        message(channel, key, { error: true, retryAt: err.retryAt });
      } finally {
        clearTimeout(timer);
        if (channel.request === request) {
          channel.request = null;
          buttons();
        }
      }
    }

    function showPage(next, focus = true) {
      if (next !== "templates" && (library.request || pendingTemplate)) changeSelection();
      page = next;
      if (page === "templates" && !repo.value) repo.value = $("repo").value.trim();
      for (const view of Object.keys(headings)) {
        $(view + "-view").hidden = view !== page;
        const nav = $("nav-" + view);
        if (view === page) nav.setAttribute("aria-current", "page");
        else nav.removeAttribute("aria-current");
      }
      document.body.dataset.view = page;
      $("storage").hidden = $("clear").hidden = page !== "write";
      $("nav-help").hidden = page === "write";
      document.title = t(headings[page]) + " · Issue Workbench";
      if (focus) {
        window.scrollTo(0, 0);
        $(page + "-view").querySelector(".hero h1").focus({ preventScroll: true });
      }
    }
    function projectAction(action, text, name) {
      const button = el("button", text, action === "write" ? "use-repo" : "secondary");
      button.type = "button";
      button.dataset.action = action;
      button.setAttribute("aria-label", text + " · " + name);
      button.addEventListener("click", () => {
        if (action === "templates") {
          if (repo.value.trim() !== name) {
            repo.value = name;
            resetList();
          }
        } else chooseRepo(name);
        showPage(action);
      });
      return button;
    }
    function renderProjects() {
      const box = $("repo-results");
      box.replaceChildren();
      $("repo-guide").hidden = projects.length > 0;
      $("repo-disclaimer").hidden = !projects.length;
      const locale = document.documentElement.lang;
      for (const item of projects) {
        const card = el("article", undefined, "card repo-item");
        const head = el("div", undefined, "repo-head");
        const name = el("h2", item.name);
        name.prepend(icon("book"));
        head.append(name);
        if (item.archived) head.append(el("span", t("repoArchived"), "optional-badge"));
        const description = el("p", item.description || t("noDescription"), "repo-description");
        description.dir = "auto";
        const meta = el("div", undefined, "repo-meta");
        const date = item.updated ? new Date(item.updated).toLocaleDateString(locale, {
          year: "numeric", month: "short", day: "numeric", timeZone: "UTC"
        }) : t("unavailable");
        for (const [symbol, text] of [
          ["code", item.language || t("noLanguage")],
          ["star", t("repoStars", item.stars?.toLocaleString(locale) ?? t("unavailable"))],
          ["time", t("repoUpdated", date)]
        ]) {
          const chip = el("span", text);
          chip.prepend(icon(symbol));
          meta.append(chip);
        }
        const links = el("div", undefined, "repo-links");
        for (const [key, suffix] of [["repository", ""], ["repoIssues", "/issues"],
          ["repoPRs", "/pulls"], ["repoReleases", "/releases"]]) {
          const link = el("a", t(key));
          link.href = item.url + suffix;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.setAttribute("aria-label", t(key) + " · " + item.name);
          link.append(icon("open"));
          links.append(link);
        }
        const actions = el("div", undefined, "repo-actions");
        actions.append(projectAction("templates", t("resultForms"), item.name),
          projectAction("write", t("resultWrite"), item.name));
        card.append(head, description, meta, links, actions);
        box.append(card);
      }
    }
    function resetProjects() {
      abort(search);
      message(search);
      search.criteria = null;
      projects = [];
      renderProjects();
    }
    function find() {
      if (search.request) return;
      const query = keyword.value.trim();
      if (IssuePrivacy.scan(query).length) {
        resetProjects();
        message(search, "repoSensitive", { error: true });
        return;
      }
      const language = $("repo-language").value;
      const sort = $("repo-sort").value;
      const criteria = JSON.stringify([query, language, sort]);
      if (criteria !== search.criteria) resetProjects();
      load(search, "repoLoading", signal => PublicRepos.search(query, { language, sort, signal }), data => {
        search.criteria = criteria;
        projects = data.items;
        const key = projects.length ? "repoMatches" : data.incomplete ? "repoNoUsable" : "repoNone";
        message(search, key, { args: [data.total, projects.length], partial: data.incomplete && projects.length > 0 });
        renderProjects();
      });
    }

    // The directory and selection describe the next request. The displayed
    // source, controls and answers belong to the last accepted file.
    function clearWork() {
      displayed = template = null;
      window.removeEventListener("beforeunload", warnOnLeave);
      $("template-work").hidden = $("template-fields").hidden = $("check-template").hidden = true;
      $("template-sensitive").hidden = true;
      $("template-form").replaceChildren();
      for (const id of ["template-source", "template-location", "form-name", "form-description",
        "form-title", "template-check-status"]) $(id).textContent = "";
    }
    function closeReplacement() {
      pendingTemplate = null;
      $("replacement-path").textContent = "";
      if (replacement.open) replacement.close();
    }
    function changeSelection() {
      closeReplacement();
      abort(library);
      message(library);
      $("template-guide").hidden = Boolean(displayed) || file.options.length > 1;
    }
    function resetList() {
      file.options.length = 1;
      file.disabled = true;
      changeSelection();
    }
    function list() {
      const name = repo.value.trim();
      if (IssuePrivacy.scan(name).length) return message(library, "templateSensitive", { error: true });
      if (!IssueSearch.validRepo(name)) return message(library, "repoInvalid", { error: true });
      load(library, "loadingList", signal => PublicRepos.list(name, { signal }), data => {
        const selected = file.value;
        file.options.length = 1;
        for (const filename of data.files) file.add(new Option(filename, filename));
        if (data.files.includes(selected)) file.value = selected;
        file.disabled = !data.files.length;
        $("template-guide").hidden = Boolean(displayed || data.files.length);
        message(library, data.files.length ? "templatesFound" : "templatesEmpty",
          { args: [data.files.length], partial: data.incomplete });
      });
    }
    function read() {
      const name = repo.value.trim(), filename = file.value;
      if (!filename) return message(library, "templateChoose", { error: true });
      if (IssuePrivacy.scan(name).length || IssuePrivacy.scan(filename).length) {
        return message(library, "templateSensitive", { error: true });
      }
      load(library, "loadingFile", signal => PublicRepos.read(name, filename, { signal }), source => {
        if (template && displayed.name.toLowerCase() === name.toLowerCase() &&
            displayed.filename === filename && $("template-source").textContent === source) {
          displayed.restored = false;
          return message(library, "templateUnchanged");
        }
        offerFile({ name, filename, source });
      });
    }
    function offerFile(next) {
      // Recheck at response time in case the user edited during the request.
      if (!hasChanges()) return showFile(next);
      pendingTemplate = next;
      message(library);
      $("replace-notice").textContent = t(next.values ? "backupReplace" : "replaceNotice");
      $("replacement-path").textContent = next.name + " / " + next.filename;
      replacement.showModal();
    }
    function showFile({ name, filename, source, values }) {
      const parsed = IssueForms.parse(filename, source);
      clearWork();
      message(backup);
      const notice = values ? "backupRestored" : parsed.kind === "form" ? "templateSupported" :
        parsed.kind === "markdown" ? "templatePlain" : "templateUnknown";
      displayed = { name, filename, notice, restored: Boolean(values) };
      $("template-guide").hidden = true;
      $("template-work").hidden = false;
      $("template-source").textContent = source;
      $("template-work").classList.toggle("with-form", parsed.kind === "form");
      message(library, notice);
      if (parsed.kind !== "form") return;
      template = { ...parsed, checked: false, controls: [] };
      $("template-fields").hidden = $("check-template").hidden = false;
      $("form-name").textContent = parsed.name || filename;
      $("form-description").textContent = parsed.description;
      $("form-render-note").hidden = !parsed.fields.some(field => field.nonstandardRender);
      $("form-title").textContent = parsed.title ? t("templateTitle") + " · " + parsed.title : "";
      parsed.fields.forEach(makeControl);
      if (values) {
        template.controls.forEach(({ controls, initial }, i) => {
          const field = template.fields[i];
          if (initial !== null) controls[0].value = values[i];
          else controls.forEach((box, j) => {
            box.checked = values[i].includes(field.multiple ? field.options[j].label : j);
          });
        });
      }
      updateCheck();
    }

    function makeControl(field, index) {
      const container = $("template-form");
      if (field.type === "markdown") {
        container.append(el("p", field.value, "template-info"));
        return;
      }
      const id = "answer-" + index;
      const multi = field.type === "checkboxes" || field.multiple;
      const block = el(multi ? "fieldset" : "div", undefined, "answer");
      const label = el(multi ? "legend" : "label", field.label);
      if (!multi) label.htmlFor = id;
      if (field.required) label.append(el("span", " *", "star"));
      const detail = el("p", field.description, "note");
      detail.id = id + "-detail";
      const hint = el("p", "", "hint");
      hint.id = id + "-hint";
      block.append(label, detail);
      const controls = [];
      if (multi) {
        field.options.forEach((option, i) => {
          const line = el("label", undefined, "choice");
          const box = el("input");
          box.type = "checkbox";
          box.value = String(i);
          box.required = option.required;
          line.append(box, el("span", option.label + (option.required ? " *" : "")));
          controls.push(box);
          block.append(line);
        });
      } else {
        const input = el(field.type === "dropdown" ? "select" : field.type === "textarea" ? "textarea" : "input");
        if (field.type === "dropdown") {
          const blank = new Option(t("templatePick"), "");
          blank.dataset.i18n = "templatePick";
          input.add(blank);
          for (const option of field.options) input.add(new Option(option.label, option.label));
        } else {
          if (field.type === "input") input.type = "text";
          else input.rows = 4;
          input.autocomplete = "off";
          input.spellcheck = false;
          input.placeholder = field.placeholder;
        }
        input.id = id;
        input.value = field.value;
        input.required = field.required;
        controls.push(input);
        block.append(input);
      }
      for (const input of controls) {
        input.setAttribute("aria-describedby", detail.id + " " + hint.id);
        input.addEventListener("input", () => updateCheck());
      }
      template.controls[index] = { controls, hint, initial: multi ? null : controls[0].value };
      block.append(hint);
      container.append(block);
    }
    function hasChanges() {
      return template?.controls.some(({ controls, initial }) =>
        initial === null ? controls.some(box => box.checked) : controls[0].value !== initial);
    }
    function warnOnLeave(event) {
      if (!hasChanges()) return;
      event.preventDefault();
      event.returnValue = true;
    }
    function answers() {
      return template.fields.map((field, i) => {
        if (field.type === "markdown") return "";
        const { controls } = template.controls[i];
        if (field.type !== "checkboxes" && !field.multiple) return controls[0].value;
        return controls.filter(box => box.checked).map(box =>
          field.multiple ? field.options[Number(box.value)].label : Number(box.value));
      });
    }
    function answerMarkdown() {
      const values = answers();
      const sections = [];
      template.fields.forEach((field, index) => {
        const value = values[index];
        if (!value?.length) return;
        const text = field.type === "checkboxes" ? value.map(i => "- [x] " + field.options[i].label).join("\n")
          : field.multiple ? value.join(", ") : value;
        sections.push({ label: field.label, text });
      });
      return IssueMarkdown.compose("", sections);
    }

    // The sole session write is an explicit, confirmed snapshot. It is never
    // refreshed on input, included in editor drafts, or sent with requests.
    function promptBackup(remove) {
      if (!remove && !template) return;
      deletingBackup = remove;
      const label = t(remove ? "backupDelete" : "backupSave");
      $("backup-title").textContent = $("confirm-backup").textContent = label;
      $("backup-notice").textContent = t(remove ? "backupDeleteNotice" : "backupNotice");
      $("backup-sensitive").hidden = remove || !IssuePrivacy.scan(answerMarkdown()).length;
      $("backup-dialog").showModal();
    }
    function deleteBackup() {
      try {
        sessionStorage.removeItem(backupKey);
        $("template-backup").hidden = true;
        return true;
      } catch {
        return false;
      }
    }
    function backupResult(key, error = false) {
      message(backup, key, { error });
      announce(t(key));
    }
    function confirmBackup() {
      $("backup-dialog").close();
      if (deletingBackup) {
        const removed = deleteBackup();
        return backupResult(removed ? "backupDeleted" : "backupDeleteError", !removed);
      }
      if (!template) return;
      const { name, filename } = displayed;
      const source = $("template-source").textContent;
      const text = JSON.stringify({ name, filename, source, values: answers() });
      if (text.length > backupLimit) return backupResult("backupWriteError", true);
      try {
        sessionStorage.setItem(backupKey, text);
      } catch {
        return backupResult("backupWriteError", true);
      }
      $("template-backup").hidden = false;
      backupResult("backupSaved");
    }
    function restoreBackup() {
      if (library.request) return;
      let record;
      try {
        const text = sessionStorage.getItem(backupKey);
        if (!text || text.length > backupLimit) throw new Error();
        const { name, filename, source, values } = JSON.parse(text);
        if (!IssueSearch.validRepo(name) || name.trim() !== name || !PublicRepos.allowedFile(filename) ||
            typeof source !== "string" || source.length > 131072 ||
            new TextEncoder().encode(source).length > 131072) throw new Error();
        const parsed = IssueForms.parse(filename, source);
        if (parsed.kind !== "form" || !IssueForms.validAnswers(parsed.fields, values)) throw new Error();
        record = { name, filename, source, values };
      } catch {
        return backupResult("backupReadError", true);
      }
      offerFile(record);
    }

    function updateCheck(moveFocus = false) {
      if (!template) return;
      if (hasChanges()) window.addEventListener("beforeunload", warnOnLeave);
      else window.removeEventListener("beforeunload", warnOnLeave);
      $("template-sensitive").hidden = !IssuePrivacy.scan(answerMarkdown()).length;
      if (!template.checked) return;
      const missing = IssueForms.missing(template.fields, answers());
      const status = $("template-check-status");
      const hasRules = template.fields.some(field => field.required);
      status.textContent = !hasRules ? t("templateNoRules") : missing.length
        ? t("templateMissingCount", missing.length) : t("templateComplete");
      status.classList.toggle("error", Boolean(missing.length));
      let first;
      template.controls.forEach(({ controls, hint }, index) => {
        const invalid = missing.includes(index);
        hint.textContent = invalid ? t("templateFill") : "";
        for (const input of controls) {
          const bad = invalid && (template.fields[index].type !== "checkboxes" || (input.required && !input.checked));
          input.setAttribute("aria-invalid", String(bad));
          if (bad && !first) first = input;
        }
      });
      if (moveFocus && first) first.focus();
    }

    function translate() {
      $("sections").setAttribute("aria-label", t("navLabel"));
      keyword.placeholder = t("repoHintText");
      $("repo-examples").setAttribute("aria-label", t("examplesHelp"));
      $("repo-examples").title = t("examplesHelp");
      document.title = t(headings[page]) + " · Issue Workbench";
      paintMessage(search);
      paintMessage(library);
      paintMessage(backup);
      renderProjects();
      if (template) {
        $("form-title").textContent = template.title ? t("templateTitle") + " · " + template.title : "";
        updateCheck();
      }
    }
    function clear() {
      keyword.value = repo.value = "";
      $("repo-language").value = "";
      $("repo-sort").value = "best";
      resetProjects();
      clearWork();
      resetList();
      message(backup);
      return deleteBackup();
    }
    for (const view of Object.keys(headings)) $("nav-" + view).addEventListener("click", () => showPage(view));
    $("nav-help").addEventListener("click", () => $("info-dialog").showModal());
    $("open-templates").addEventListener("click", () => showPage("templates"));
    $("open-discover").addEventListener("click", () => showPage("discover"));
    for (const language of PublicRepos.languages) $("repo-language").add(new Option(language, language));
    for (const button of $("repo-examples").querySelectorAll("button")) {
      button.addEventListener("click", () => {
        keyword.value = button.dataset.example;
        resetProjects();
        keyword.focus();
      });
    }
    keyword.addEventListener("input", resetProjects);
    for (const id of ["repo-language", "repo-sort"]) $(id).addEventListener("change", resetProjects);
    keyword.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing && !event.repeat) {
        event.preventDefault();
        find();
      }
    });
    $("find-repos").addEventListener("click", find);
    repo.addEventListener("input", resetList);
    file.addEventListener("change", changeSelection);
    $("list-templates").addEventListener("click", list);
    $("read-template").addEventListener("click", read);
    $("backup-template").addEventListener("click", () => promptBackup(false));
    $("delete-backup").addEventListener("click", () => promptBackup(true));
    $("confirm-backup").addEventListener("click", confirmBackup);
    $("restore-template").addEventListener("click", restoreBackup);
    try {
      $("template-backup").hidden = sessionStorage.getItem(backupKey) === null;
    } catch { /* Storage is optional. A save attempt will report any failure. */ }
    function keepTemplate() {
      closeReplacement();
      message(library, "templateKept");
    }
    $("keep-template").addEventListener("click", keepTemplate);
    replacement.addEventListener("cancel", keepTemplate);
    $("replace-template").addEventListener("click", () => {
      const next = pendingTemplate;
      closeReplacement();
      if (next) showFile(next);
    });
    $("check-template").addEventListener("click", () => {
      if (!template) return;
      template.checked = true;
      updateCheck(true);
    });
    $("copy-template").addEventListener("click", () => {
      if (!template) return;
      const text = answerMarkdown();
      if (text) copyText(text);
      else announce(t("templateNoAnswers"));
    });
    window.addEventListener("pagehide", () => {
      for (const channel of [search, library]) {
        if (channel.request) {
          abort(channel);
          message(channel, "requestCancelled", { error: true });
        }
      }
    });
    $("write-view").querySelector(".hero h1").tabIndex = -1;
    showPage(page, false);
    translate();
    return { translate, clear };
  }

  globalThis.IssueDiscovery = Object.freeze({ attach });
})();
