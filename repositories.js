// Public GitHub repository discovery and explicit template reads. No request
// occurs until the caller invokes one of the three methods.
(() => {
  "use strict";

  const { githubJSON, validRepo } = globalThis.IssueSearch || require("./github.js");
  const languages = Object.freeze([
    "JavaScript", "TypeScript", "Python", "Java", "Go", "Rust", "C", "C++", "C#",
    "Kotlin", "Swift", "Dart", "PHP", "Ruby", "R", "Shell", "HTML", "CSS", "Vue"
  ]);
  const directory = ".github/ISSUE_TEMPLATE";
  const maxBytes = 128 * 1024;
  const extensions = /\.(?:md|ya?ml)$/i;

  function fail(code) {
    throw Object.assign(new Error(code), { code });
  }

  function displayText(value, limit) {
    if (typeof value !== "string") return null;
    const text = value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
    return text.length > limit ? text.slice(0, limit) + "…" : text || null;
  }

  function timestamp(value) {
    if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return null;
    const date = new Date(value);
    return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value.slice(0, 19)) ? value : null;
  }

  function repository(row) {
    const name = row?.full_name;
    if (!validRepo(name) || name !== name.trim()) return null;
    // Require explicit public metadata and discard conflicting identifiers.
    if (row.private !== false && row.visibility !== "public") return null;
    if (("private" in row && row.private !== false) ||
        ("visibility" in row && row.visibility !== "public")) return null;
    const url = "https://github.com/" + name;
    if ("html_url" in row && (typeof row.html_url !== "string" ||
        row.html_url.toLowerCase() !== url.toLowerCase())) return null;
    return {
      name, url,
      description: displayText(row.description, 500),
      language: displayText(row.language, 60),
      stars: Number.isSafeInteger(row.stargazers_count) && row.stargazers_count >= 0 ? row.stargazers_count : null,
      updated: timestamp(row.updated_at),
      archived: typeof row.archived === "boolean" ? row.archived : null
    };
  }

  async function search(keyword, { language = "", sort = "best", signal, fetchImpl } = {}) {
    const input = typeof keyword === "string" ? keyword.normalize("NFKC").trim() : "";
    if (!input || input.length > 100 || !/[\p{L}\p{N}]/u.test(input) ||
        !/^[\p{L}\p{N}\p{M} .+#_/-]+$/u.test(input) ||
        (language !== "" && !languages.includes(language)) ||
        !["best", "stars", "updated"].includes(sort)) fail("invalid");

    // Quote each word separately: multi-word queries do not require an exact
    // phrase, and words such as OR cannot turn into search operators.
    const words = input.split(/ +/).map(word => '"' + word + '"');
    const url = new URL("https://api.github.com/search/repositories");
    const qualifiers = language ? " language:" + language : "";
    url.searchParams.set("q", words.join(" ") + " is:public" + qualifiers);
    url.searchParams.set("per_page", "10");
    if (sort !== "best") {
      url.searchParams.set("sort", sort);
      url.searchParams.set("order", "desc");
    }
    const data = await githubJSON(url, { signal, fetchImpl });
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total_count) ||
        data.total_count < data.items.length) fail("api");
    const seen = new Set();
    const items = [];
    for (const row of data.items.slice(0, 10)) {
      const item = repository(row);
      if (!item || seen.has(item.name.toLowerCase())) continue;
      seen.add(item.name.toLowerCase());
      items.push(item);
    }
    const incomplete = data.incomplete_results === true || items.length !== data.items.length ||
      (data.total_count > 0 && !items.length);
    return { items, total: data.total_count, incomplete };
  }

  function allowedFile(name) {
    return typeof name === "string" && name.length <= 255 && extensions.test(name) &&
      !/^config\.ya?ml$/i.test(name) && !name.includes("..") &&
      /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M}_.() -]*$/u.test(name);
  }

  function contents(repo, suffix = "") {
    if (!validRepo(repo)) fail("invalid");
    return new URL("https://api.github.com/repos/" + repo.trim() + "/contents/" + directory + suffix);
  }

  async function list(repo, options) {
    const data = await githubJSON(contents(repo), options);
    if (!Array.isArray(data)) fail("api");
    const names = new Set();
    let incomplete = data.length >= 1000;
    for (const row of data.slice(0, 1000)) {
      if (row?.type !== "file" || typeof row.name !== "string" ||
          !extensions.test(row.name) || /^config\.ya?ml$/i.test(row.name)) continue;
      if (!allowedFile(row.name) || row.path !== directory + "/" + row.name ||
          row.submodule_git_url || row.target || names.size >= 50) {
        incomplete = true;
        continue;
      }
      names.add(row.name);
    }
    return { files: [...names], incomplete };
  }

  async function read(repo, filename, options) {
    if (!allowedFile(filename)) fail("invalid");
    // Never follow arbitrary API-provided links or download_url values.
    const data = await githubJSON(contents(repo, "/" + encodeURIComponent(filename)), options);
    if (data?.type !== "file" || data.name !== filename || data.path !== directory + "/" + filename ||
        data.submodule_git_url || data.target) fail("api");
    if (data.size > maxBytes) fail("tooLarge");
    if (data.encoding !== "base64" || typeof data.content !== "string") fail("unsupported");
    const encoded = data.content.replace(/[\r\n]/g, "");
    if (encoded.length > 4 * Math.ceil(maxBytes / 3)) fail("tooLarge");
    if (encoded.length % 4 || !/^[a-zA-Z0-9+/]*={0,2}$/.test(encoded)) fail("unsupported");
    const bytes = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
    if (bytes.length > maxBytes) fail("tooLarge");
    if ("size" in data && data.size !== bytes.length) fail("api");
    if (bytes.includes(0)) fail("unsupported");
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      fail("unsupported");
    }
  }

  const api = Object.freeze({ languages, search, list, read, allowedFile });
  globalThis.PublicRepos = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
