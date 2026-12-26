// Conservative, local hints only. Never return the matching text or keep scan state.
(() => {
  "use strict";

  const urlLogin = /\b[a-z][\w+.-]{1,20}:\/\/[^\s:/@]{1,128}:[^\s/@]{1,256}@/gi;
  const credentials = [
    /-----BEGIN (?:[A-Z0-9 ]{1,32} )?PRIVATE KEY-----/i,
    /\b(?:gh[pours]_|github_pat_|glpat-|xox[baprs]-|sk[-_]|rk_live_|AIza)[\w-]{12,}/i,
    /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
    /\beyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]{6,}/,
    /\b(?:bearer|authorization[ \t]*:[ \t]*(?:basic|token))[ \t]+[\w+./~-]{6,}/i,
    // Also match quoted keys, environment variables and Chinese labels.
    /(?:^|[^a-z0-9])(?:(?:api|access|private)[ _-]?key|token|(?:access|refresh|auth|id)token|(?:client[ _-]?)?secret(?:[ _-]?key)?|password|passwd|pwd|密码|口令|密钥|令牌)["'`]?\s*[:=：]\s*["'`]?(?!(?:redacted|null|undefined)\b)[^\s"'`<>{}\[\]$*.,;=]/i,
  ];
  // A single local-part character is enough for a hint. Avoid rescanning long logs.
  const email = /[\p{L}\p{N}_%+~-]@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63})*\.\p{L}{2,63}/u;
  const phones = [
    /(?:^|[^\w])(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}(?!\w)/,
    /(?:^|[^\w])0[1-9]\d{1,2}[ -]\d{7,8}(?!\w)/,
    /(?:^|[^\w])(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[ .-]?[2-9]\d{2}[ .-]?\d{4}(?!\w)/,
    /(?:^|[^\w])\+[1-9](?:[ -]?\d){7,14}(?!\w)/,
  ];
  const ipv4 = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|\d{1,2})\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|\d{1,2})\b/;
  const userPath = /(?:\b[a-z]:[\\/]users[\\/]|(?:^|[^\w.-])\/(?:users|home|mnt\/[a-z]\/users)\/)[\p{L}\p{N}_.-]/iu;

  function hasIPv6(text) {
    if (!text.includes(":")) return false;
    // Check bounded groups rather than using a large regex for compressed forms.
    for (const [, address] of text.matchAll(/(?:^|[^\w:])([\da-f]{0,4}:[:\da-f]{1,38})(?![\w:])/gi)) {
      if (address === "::") continue;
      const halves = address.split("::");
      if (halves.length > 2) continue;
      const groups = halves.flatMap(part => part ? part.split(":") : []);
      if (halves.length === 1 ? groups.length !== 8 : groups.length >= 8) continue;
      if (groups.every(group => group.length >= 1 && group.length <= 4)) return true;
    }
    return false;
  }

  function scan(text) {
    if (typeof text !== "string" || !text) return [];
    // Apply the same normalization as the search keyword extractor.
    text = text.normalize("NFKC");
    const found = [];
    // A URL with embedded credentials can otherwise also look like an email.
    const noLogins = text.includes("@") ? text.replace(urlLogin, " ") : text;
    if (noLogins !== text || credentials.some(pattern => pattern.test(text))) found.push("credential");
    if (noLogins.includes("@") && email.test(noLogins)) found.push("email");
    if (phones.some(pattern => pattern.test(text))) found.push("phone");
    if (ipv4.test(text) || hasIPv6(text)) found.push("ip");
    if (userPath.test(text)) found.push("path");
    return found;
  }

  globalThis.IssuePrivacy = Object.freeze({ scan });
})();
