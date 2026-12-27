// A deliberately small subset of GitHub Issue Forms. No YAML tags, alias
// expansion or object construction. Reject the whole form on ambiguity.
(() => {
  "use strict";

  function check(condition) {
    if (!condition) throw new Error("Unsupported issue form");
  }

  const pair = /^([a-zA-Z][\w-]*) *:(?: +(.*))?$/;
  const dash = /^-(?: +|$)/;
  const isList = value => Array.isArray(value);
  const escapes = { '"': '"', "\\": "\\", "/": "/", n: "\n", t: "\t" };

  // YAML has fixed-width escapes beyond JSON, including eight-digit \U.
  // Decode only inside a single double-quoted scalar, in one pass. A decoded
  // quote or backslash is data and cannot introduce a new token or escape.
  function doubleQuoted(text) {
    const quoted = /^"((?:[^"\\]|\\.)*)"(?: +#.*)?$/.exec(text);
    check(quoted);
    const value = quoted[1].replace(/\\(U[\da-fA-F]{8}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|.)/g, (_, token) => {
      if (token.length === 1) {
        check(Object.hasOwn(escapes, token));
        return escapes[token];
      }
      const point = Number.parseInt(token.slice(1), 16);
      check(point <= 0x10ffff && (point < 0xd800 || point > 0xdfff));
      return String.fromCodePoint(point);
    });
    check(!/[\x00-\x08\x0b-\x1f\x7f-\x9f\u2028\u2029]/.test(value));
    return value;
  }

  function atom(text) {
    if (text.startsWith('"')) return doubleQuoted(text);
    if (text.startsWith("'")) {
      const quoted = /^'((?:[^']|'')*)'(?: +#.*)?$/.exec(text);
      check(quoted);
      return quoted[1].replaceAll("''", "'");
    }
    const value = text.replace(/ #.*$/, "").trimEnd();
    if (/^(true|True|TRUE|false|False|FALSE)$/.test(value)) return value.toLowerCase() === "true";
    if (/^(0|[1-9]\d*)$/.test(value)) return Number(value);
    // Require quotes where YAML versions can disagree on the scalar type.
    check(!/^(?:yes|no|on|off|true|false|null|~|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i.test(value));
    check(value && !/^(?:[&*!#>|%@,\x60[\]{}]|[-?](?: |$))|:(?: |$)/.test(value));
    return value;
  }

  // Only flat, single-line lists. Find separators before decoding an item,
  // so escaped quotes, commas and brackets inside quotes remain data.
  function inlineList(text) {
    const quoted = /"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/y;
    const items = [];
    let i = 1;
    while (i < text.length) {
      while (text[i] === " ") i++;
      if (text[i] === "]") break;
      const start = i;
      if (text[i] === '"' || text[i] === "'") {
        quoted.lastIndex = i;
        check(quoted.test(text));
        i = quoted.lastIndex;
      } else {
        while (i < text.length && text[i] !== "," && text[i] !== "]") i++;
        check(!/[[{}]|(?:^| )#/.test(text.slice(start, i)));
      }
      items.push(atom(text.slice(start, i).trimEnd()));
      while (text[i] === " ") i++;
      if (text[i] === "]") break;
      check(text[i++] === ",");
    }
    check(/^\](?: +#.*)?$/.test(text.slice(i)));
    return items;
  }

  function scalar(text) {
    if (text.startsWith("[")) return inlineList(text);
    if (text.startsWith("{")) {
      const validation = /^\{ *required *: +(true|false) *\}(?: +#.*)?$/.exec(text);
      check(validation);
      return { required: validation[1] === "true" };
    }
    return atom(text);
  }

  function decode(source) {
    check(!/[\x00-\x09\x0b\x0c\x0e-\x1f\x7f\u0085\u2028\u2029]/.test(source));
    const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
    check(lines.length <= 4096);
    let cursor = 0;

    function peek() {
      while (cursor < lines.length) {
        const raw = lines[cursor];
        const indent = /^ */.exec(raw)[0].length;
        const text = raw.slice(indent).trimEnd();
        if (text && !text.startsWith("#")) return { indent, text };
        cursor++;
      }
      return null;
    }

    function multiline(parent, marker) {
      const folded = marker[0] === ">";
      const values = [];
      let indent;
      while (cursor < lines.length) {
        const raw = lines[cursor];
        const width = /^ */.exec(raw)[0].length;
        if (width < raw.length) {
          if (width <= parent) break;
          indent ??= width;
          check(width >= indent && (!folded || width === indent));
        }
        values.push(width === raw.length ? "" : raw.slice(indent));
        cursor++;
      }
      let text = values.join("\n") + (cursor < lines.length ? "\n" : "");
      if (folded) {
        text = text.replace(/([^\n])(\n+)(?=[^\n])/g,
          (_, char, sep) => char + (sep.length === 1 ? " " : sep.slice(1)));
      }
      if (marker.endsWith("+")) return text;
      if (marker.endsWith("-") || !text.trim()) return text.replace(/\n+$/, "");
      return text.replace(/\n+$/, "\n");
    }

    function child(indent, depth, allowList) {
      const next = peek();
      check(next && (next.indent > indent ||
        (allowList && next.indent === indent && dash.test(next.text))));
      return block(next.indent, depth + 1);
    }

    function block(indent, depth) {
      check(depth < 10);
      const list = dash.test(peek().text);
      const result = list ? [] : Object.create(null);
      for (let row = peek(); row && row.indent === indent; row = peek()) {
        if (depth === 0 && /^\.\.\.(?: +#.*)?$/.test(row.text)) break;
        const prefix = dash.exec(row.text);
        if (list !== Boolean(prefix)) break;
        if (list) {
          const item = row.text.slice(prefix[0].length);
          if (pair.test(item)) {
            // Turn "- type: input" into a virtual mapping at the column of "type".
            lines[cursor] = " ".repeat(indent + prefix[0].length) + item;
            result.push(block(indent + prefix[0].length, depth + 1));
          } else {
            cursor++;
            result.push(!item || item.startsWith("#") ? child(indent, depth, false) : scalar(item));
          }
        } else {
          const entry = pair.exec(row.text);
          check(entry && !Object.hasOwn(result, entry[1]));
          cursor++;
          const [, key, raw] = entry;
          const marker = /^([|>][+-]?)(?: +#.*)?$/.exec(raw || "");
          if (!raw || raw.startsWith("#")) result[key] = child(indent, depth, true);
          else if (marker) result[key] = multiline(indent, marker[1]);
          else result[key] = scalar(raw);
        }
      }
      return result;
    }

    if (/^---(?: +#.*)?$/.test(peek()?.text)) cursor++;
    check(peek()?.indent === 0);
    const doc = block(0, 0);
    if (peek()?.indent === 0 && /^\.\.\.(?: +#.*)?$/.test(peek().text)) cursor++;
    check(!peek());
    return doc;
  }

  function keys(obj, allowed) {
    check(obj && typeof obj === "object" && !isList(obj));
    check(Object.keys(obj).every(key => allowed.includes(key)));
  }

  function string(value, mandatory = false) {
    if (value === undefined && !mandatory) return "";
    check(typeof value === "string" && (!mandatory || value.trim()));
    return value;
  }

  function flag(value) {
    check(value === undefined || typeof value === "boolean");
    return value === true;
  }

  function control(item) {
    keys(item, ["type", "attributes", "id", "validations"]);
    const { type, attributes: attrs, validations } = item;
    const common = ["label", "description"];
    const supported = {
      markdown: ["value"],
      input: [...common, "placeholder", "value"],
      textarea: [...common, "placeholder", "value", "render"],
      dropdown: [...common, "multiple", "options", "default"],
      checkboxes: [...common, "options"]
    };
    check(typeof type === "string" && Object.hasOwn(supported, type));
    keys(attrs, supported[type]);
    const field = {
      type, label: string(attrs.label, type !== "markdown"),
      description: string(attrs.description), placeholder: string(attrs.placeholder),
      value: string(attrs.value, type === "markdown"), multiple: flag(attrs.multiple),
      required: false, options: []
    };
    if (type === "input") check(!/[\n\r]/.test(field.value));
    // Some public templates use a boolean instead of a language name.
    // This display hint cannot set or override any validation rule.
    if (typeof attrs.render === "boolean") field.nonstandardRender = true;
    else if (attrs.render !== undefined) string(attrs.render, true);
    if (validations !== undefined) {
      check(type !== "markdown" && type !== "checkboxes");
      keys(validations, ["required"]);
      field.required = flag(validations.required);
    }
    if (type === "dropdown" || type === "checkboxes") {
      check(isList(attrs.options) && attrs.options.length > 0 && attrs.options.length <= 128);
      field.options = attrs.options.map(option => {
        if (type === "dropdown") return { label: string(option, true), required: false };
        keys(option, ["label", "required"]);
        return { label: string(option.label, true), required: flag(option.required) };
      });
      check(new Set(field.options.map(o => o.label.trim())).size === field.options.length);
      if (type === "checkboxes") field.required = field.options.some(o => o.required);
      if (attrs.default !== undefined) {
        check(!field.multiple && Number.isInteger(attrs.default) && field.options[attrs.default]);
        check(!field.options.some(o => /^(none|n\/a)$/i.test(o.label.trim())));
        field.value = field.options[attrs.default].label;
      }
    }
    return field;
  }

  function parse(filename, source) {
    if (typeof filename !== "string" || typeof source !== "string" || source.length > 131072)
      return { kind: "unsupported" };
    if (/\.md$/i.test(filename)) return { kind: "markdown" };
    if (!/\.ya?ml$/i.test(filename)) return { kind: "unsupported" };
    try {
      const doc = decode(source);
      keys(doc, ["name", "description", "title", "type", "labels", "assignees", "projects", "body"]);
      for (const name of ["labels", "assignees", "projects"]) {
        const meta = doc[name];
        if (meta === undefined) continue;
        // GitHub also allows comma-delimited strings for these three fields.
        // Metadata is never applied or used to derive requirements.
        const values = typeof meta === "string" ? meta.split(",") : meta;
        check(isList(values) && values.every(value => typeof value === "string" && value.trim()));
      }
      if (doc.type !== undefined) string(doc.type, true);
      check(isList(doc.body) && doc.body.length > 0 && doc.body.length <= 80);
      const ids = new Set();
      const fields = doc.body.map(item => {
        const field = control(item);
        if (item.id !== undefined) {
          const id = string(item.id, true);
          check(/^[\w-]+$/.test(id) && !ids.has(id));
          ids.add(id);
        }
        return field;
      });
      check(fields.some(field => field.type !== "markdown"));
      return {
        kind: "form", name: string(doc.name), title: string(doc.title),
        description: string(doc.description), fields
      };
    } catch {
      return { kind: "unsupported" };
    }
  }

  function missing(fields, answers) {
    const absent = [];
    fields.forEach((field, index) => {
      if (!field.required) return;
      const answer = answers[index];
      let filled;
      if (field.type === "checkboxes") {
        filled = isList(answer) && field.options.every((o, i) => !o.required || answer.includes(i));
      } else if (field.type === "dropdown") {
        const choices = field.multiple ? answer : [answer];
        filled = isList(choices) && choices.length && choices.every(value =>
          field.options.some(option => option.label === value));
      } else {
        filled = typeof answer === "string" && Boolean(answer.trim());
      }
      if (!filled) absent.push(index);
    });
    return absent;
  }

  // Session storage is untrusted. Validate every entry, including optional
  // answers, against freshly parsed fields before touching the visible form.
  function validAnswers(fields, values) {
    if (!isList(values) || values.length !== fields.length) return false;
    return fields.every((field, i) => {
      const value = values[i];
      if (field.type === "markdown") return value === "";
      if (field.type === "checkboxes" || field.multiple) {
        if (!isList(value) || value.length > field.options.length ||
            new Set(value).size !== value.length) return false;
        return value.every(v => field.multiple
          ? field.options.some(o => o.label === v)
          : Number.isInteger(v) && v >= 0 && v < field.options.length);
      }
      if (typeof value !== "string" || /[\r\0]/.test(value)) return false;
      if (field.type === "dropdown") return !value || field.options.some(o => o.label === value);
      return field.type === "textarea" || !value.includes("\n");
    });
  }

  const api = Object.freeze({ parse, missing, validAnswers });
  globalThis.IssueForms = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
