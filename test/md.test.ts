// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/md";

describe("renderMarkdown", () => {
  it("renders bold, lists and code without running markup", () => {
    const el = renderMarkdown("Hi **there**.\n\n1. **One** — first\n2. Two\n\n- a\n- b\n\n```ts\nconst x = 1;\n```\n<img src=x onerror=alert(1)>");
    expect(el.querySelector("strong")?.textContent).toBe("there");
    expect(el.querySelectorAll("ol li")).toHaveLength(2);
    expect(el.querySelector("ol li strong")?.textContent).toBe("One");
    expect(el.querySelectorAll("ul li")).toHaveLength(2);
    expect(el.querySelector("pre code")?.textContent).toBe("const x = 1;");
    expect(el.querySelector("img")).toBeNull();
    expect(el.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("keeps a plain two-line reply as text", () => {
    const el = renderMarkdown("Thanks for covering my meeting.\nI owe you one!");
    expect(el.querySelectorAll("p")).toHaveLength(1);
    expect(el.querySelectorAll("br")).toHaveLength(1);
    expect(el.textContent).toBe("Thanks for covering my meeting.I owe you one!");
  });

  it("handles headings and italics", () => {
    const el = renderMarkdown("## Plan\nShip it *today*, not tomorrow.");
    expect(el.querySelector("h4")?.textContent).toBe("Plan");
    expect(el.querySelector("em")?.textContent).toBe("today");
  });
});
