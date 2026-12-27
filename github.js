// A classic script so the workbench can also run from file://.
(() => {
  "use strict";

  const segmenter = typeof globalThis.Intl?.Segmenter === "function"
    ? new Intl.Segmenter("zh", { granularity: "word" })
    : null;
  const skip = new Set((
    "bug fix feat feature request issue please the and for from not with when after before " +
    "does do is are to as of on in at by or an it can cannot should be would " +
    "问题 功能 请求 建议 希望 支持 无法 不能 可以 一个 如何 之后 时候"
  ).split(" "));

  function validRepo(repo) {
    if (typeof repo !== "string") return false;
    const parts = repo.trim().split("/");
    return parts.length === 2 &&
      /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i.test(parts[0]) &&
      /^[a-z0-9_.-]{1,100}$/i.test(parts[1]) && ![".", ".."].includes(parts[1]);
  }

  // The UI can show these exact terms before a search. No raw query syntax
  // (qualifiers, quotes, wildcards, etc.) passes through from the title.
  function keywords(title) {
    if (typeof title !== "string") return [];
    const text = title.normalize("NFKC").toLowerCase();
    const spaced = segmenter
      ? Array.from(segmenter.segment(text), part => part.segment).join(" ")
      : text.replace(/\p{Script=Han}{1,2}/gu, " $& ");
    const words = [...new Set(spaced.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) || [])]
      .filter(word => word.length <= 32);
    const relevant = words.filter(word => word.length > 1 && !skip.has(word));
    return (relevant.length ? relevant : words).slice(0, 2);
  }

  // Compare sets of adjacent characters, including across word boundaries.
  function bigrams(title) {
    const chars = Array.from(title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, ""));
    return new Set(chars.length < 2 ? chars : chars.slice(1).map((next, i) => chars[i] + next));
  }

  function score(a, b) {
    let common = 0;
    for (const pair of b) if (a.has(pair)) common++;
    return Math.round(200 * common / (a.size + b.size || 1));
  }

  function failure(code) {
    return Object.assign(new Error(code), { code });
  }

  function retryAfter(value, now) {
    if (!value) return;
    if (/^\d+$/.test(value)) {
      const time = now + Number(value) * 1000;
      if (time > now && time <= 8.64e15) return time;
      return;
    }
    // Date.parse alone accepts unrelated strings such as "2030-01-01".
    // Require a valid HTTP date in the standard format emitted by toUTCString.
    const time = Date.parse(value);
    if (time > now && new Date(time).toUTCString() === value) return time;
  }

  function responseError({ status, headers }, message) {
    if (status === 404 || status === 422) return failure("missing");
    const now = Date.now();
    const after = retryAfter(headers?.get("Retry-After"), now);
    const limited = status === 429 || (status === 403 && (
      headers?.get("X-RateLimit-Remaining") === "0" ||
      (typeof message === "string" && /rate limit|abuse detection/i.test(message)) ||
      (!message && after !== undefined)
    ));
    const error = failure(limited ? "rate" : "api");
    if (after && (limited || status === 503)) {
      error.retryAt = after;
    } else if (limited) {
      const reset = headers?.get("X-RateLimit-Reset");
      const time = /^\d+$/.test(reset) ? Number(reset) * 1000 : 0;
      if (time > now && time <= 8.64e15) error.retryAt = time;
    }
    return error;
  }

  // This is advice only. Never schedule a request on behalf of the user.
  function retryHint(t, code, retryAt, locale) {
    if ((code === "rate" || code === "api") && Number.isFinite(retryAt) &&
        retryAt > 0 && retryAt <= 8.64e15) {
      return t("retry", new Date(retryAt).toLocaleString(locale));
    }
    return code === "rate" ? t("rateWait") : "";
  }

  function rank(data, repo, title) {
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total_count) ||
        data.total_count < data.items.length) {
      throw failure("api");
    }
    const source = bigrams(title);
    const items = [];
    const seen = new Set();
    for (const item of data.items.slice(0, 30)) {
      if (!item || item.pull_request || !Number.isSafeInteger(item.number) || item.number < 1 ||
          seen.has(item.number) || typeof item.title !== "string" || !item.title.trim() ||
          !["open", "closed"].includes(item.state)) continue;
      // Never link to an arbitrary URL supplied by an API response.
      const url = `https://github.com/${repo}/issues/${item.number}`;
      if (typeof item.html_url !== "string" || item.html_url.toLowerCase() !== url.toLowerCase()) continue;
      seen.add(item.number);
      items.push({
        number: item.number, title: item.title, url, state: item.state,
        score: score(source, bigrams(item.title))
      });
    }
    items.sort((a, b) => b.score - a.score); // Stable ties keep GitHub's best-match order.
    return {
      items: items.slice(0, 8), total: data.total_count,
      incomplete: data.incomplete_results === true || items.length !== data.items.length ||
        (data.total_count > 0 && !items.length)
    };
  }

  // Share the same anonymous, read-only transport across public GitHub tools.
  async function githubJSON(url, { signal, fetchImpl = globalThis.fetch } = {}) {
    if (!(url instanceof URL) || url.origin !== "https://api.github.com" ||
        url.username || url.password) throw failure("invalid");
    let response, data;
    try {
      signal?.throwIfAborted?.();
      response = await fetchImpl(url.href, {
        method: "GET", headers: { Accept: "application/vnd.github+json" },
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
        cache: "no-store", signal
      });
      if (response.ok || response.status === 403) data = await response.json();
      signal?.throwIfAborted?.();
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") throw error;
      if (!response || (response.ok && error instanceof TypeError)) throw failure("network");
      if (response.ok) throw failure("api");
    }
    if (!response.ok) throw responseError(response, data?.message);
    return data;
  }

  async function search(repo, title, options) {
    const terms = keywords(title);
    if (!validRepo(repo) || !terms.length) throw failure("invalid");
    repo = repo.trim();
    const url = new URL("https://api.github.com/search/issues");
    const query = terms.map(term => `"${term}"`).join(" ");
    url.searchParams.set("q", `repo:${repo} is:issue in:title ${query}`);
    url.searchParams.set("per_page", "30");
    return rank(await githubJSON(url, options), repo, title);
  }

  const api = Object.freeze({ validRepo, keywords, search, githubJSON, retryHint });
  globalThis.IssueSearch = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
