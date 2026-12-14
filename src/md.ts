// A small Markdown renderer for model answers. It builds DOM nodes and never
// uses innerHTML, so nothing a model writes can run as code on the page.
import { h } from "./dom";

type Inline = Node | string;

function inline(text: string): Inline[] {
  const out: Inline[] = [];
  // **bold**, __bold__, *italic*, _italic_, `code`, [label](url) -> label
  const re = /(\*\*|__)(.+?)\1|(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\w)|(?<![\w_])_(?!\s)(.+?)(?<!\s)_(?!\w)|`([^`]+)`|\[([^\]]+)\]\([^)]*\)/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[2] !== undefined) out.push(h("strong", {}, ...inline(m[2])));
    else if (m[3] !== undefined) out.push(h("em", {}, ...inline(m[3])));
    else if (m[4] !== undefined) out.push(h("em", {}, ...inline(m[4])));
    else if (m[5] !== undefined) out.push(h("code", {}, m[5]));
    else if (m[6] !== undefined) out.push(...inline(m[6]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function renderMarkdown(src: string): HTMLElement {
  const root = h("div", { class: "md" });
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  let para: string[] = [];
  // Keep the model's own line breaks inside a paragraph, as in a short email.
  const flush = () => {
    if (para.length) {
      const p = h("p");
      para.forEach((l, n) => {
        if (n) p.append(h("br"));
        p.append(...inline(l));
      });
      root.append(p);
    }
    para = [];
  };

  while (i < lines.length) {
    const line = lines[i]!;
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)\s*$/);
    if (fence) {
      flush();
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) body.push(lines[i++]!);
      i++;
      root.append(h("pre", {}, h("code", {}, body.join("\n"))));
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      flush();
      root.append(h(heading[1]!.length <= 2 ? "h4" : "h5", {}, ...inline(heading[2]!.replace(/\s*#+\s*$/, ""))));
      i++;
      continue;
    }
    if (/^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$|^\s*(?:_\s*){3,}$/.test(line)) {
      flush();
      root.append(h("hr"));
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      flush();
      const body: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) body.push(lines[i++]!.replace(/^\s*>\s?/, ""));
      root.append(h("blockquote", {}, ...inline(body.join(" "))));
      continue;
    }
    const bullet = /^\s*(?:[-*+•])\s+(.*)$/;
    const number = /^\s*(\d+)[.)]\s+(.*)$/;
    if (bullet.test(line) || number.test(line)) {
      flush();
      const ordered = number.test(line);
      const re = ordered ? number : bullet;
      const start = ordered ? Number(line.match(number)![1]) : 1;
      const list = h(ordered ? "ol" : "ul", ordered && start !== 1 ? { start } : {});
      let item: HTMLElement | null = null;
      while (i < lines.length) {
        const l = lines[i]!;
        const m = l.match(re);
        if (m) {
          item = h("li", {}, ...inline(ordered ? m[2]! : m[1]!));
          list.append(item);
          i++;
        } else if (item && /^\s{2,}\S/.test(l) && !bullet.test(l) && !number.test(l)) {
          item.append(" ", ...inline(l.trim()));
          i++;
        } else if (item && /^\s{2,}/.test(l) && (bullet.test(l) || number.test(l))) {
          // A nested point: keep it under the item as plain text.
          const n = l.match(bullet) ?? l.match(number);
          item.append(h("div", { class: "sub" }, ...inline((n![2] ?? n![1])!)));
          i++;
        } else break;
      }
      root.append(list);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flush();
  return root;
}
