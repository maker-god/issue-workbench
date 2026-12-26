// Keep the exported Markdown independent from the small, inert local preview.
(() => {
  "use strict";

  function compose(title, sections) {
    const blocks = title.trim() ? ["# " + title.trim()] : [];
    for (const { label, text } of sections) {
      if (text.trim()) blocks.push("## " + label + "\n\n" + text.trimEnd().replace(/^(?:[ \t]*\n)+/, ""));
    }
    return blocks.join("\n\n");
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // No HTML parser, network-loaded images or interactive links. Unrecognized
  // syntax stays visible as text, including inside partially typed expressions.
  function inline(node, line) {
    const pattern = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
    let start = 0;
    for (const match of line.matchAll(pattern)) {
      const [, code, bold, italic] = match;
      node.append(line.slice(start, match.index),
        element(code ? "code" : bold ? "strong" : "em", code || bold || italic));
      start = match.index + match[0].length;
    }
    node.append(line.slice(start));
  }

  function render(target, markdown) {
    const content = document.createDocumentFragment();
    let group = null, fence = "", code = [];
    for (const line of markdown.split(/\r?\n/)) {
      const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (delimiter && delimiter[1].startsWith(fence) && !delimiter[2].trim()) {
          content.append(element("pre", code.join("\n")));
          fence = "";
          code = [];
        } else code.push(line);
        continue;
      }
      if (delimiter) {
        group = null;
        fence = delimiter[1];
        continue;
      }
      if (!line.trim()) {
        group = null;
        continue;
      }
      const heading = /^(#{1,4})\s+(.+)$/.exec(line);
      if (heading) {
        const node = element("h" + heading[1].length);
        inline(node, heading[2]);
        content.append(node);
        group = null;
        continue;
      }
      const item = /^\s*(?:(\d{1,9})[.)]|[-*+])\s+(.*)$/.exec(line);
      const tag = item ? (item[1] ? "ol" : "ul") : line.startsWith(">") ? "blockquote" : "p";
      if (group?.localName !== tag) {
        group = element(tag);
        if (tag === "ol") group.start = Number(item[1]);
        content.append(group);
      }
      if (item) {
        const li = element("li");
        inline(li, item[2]);
        group.append(li);
      } else {
        if (group.hasChildNodes()) group.append(element("br"));
        inline(group, line.replace(/^> ?/, ""));
      }
    }
    if (fence) content.append(element("pre", code.join("\n")));
    target.replaceChildren(content);
  }

  globalThis.IssueMarkdown = Object.freeze({ compose, render });
})();
