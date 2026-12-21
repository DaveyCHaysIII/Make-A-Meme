import { describe, expect, it } from "vitest";
import { checkQaAttached, checkQaComplete, needsLinuxQa, newlyTicked, parseQaFile, qaReport } from "../../scripts/qa-lib";

const file = (path: string, content: string) => ({ path, content });

describe("parseQaFile", () => {
  it("reads the title and checked/unchecked tasks", () => {
    const f = parseQaFile("qa/pending/x.md", "# QA: Scissors\n\n- [ ] one\n- [x] two\n* [X] three\nnot a task\n");
    expect(f.title).toBe("Scissors");
    expect(f.tasks.map((t) => [t.text, t.done])).toEqual([
      ["one", false],
      ["two", true],
      ["three", true],
    ]);
    expect(f.tasks[0]?.line).toBe(3);
  });

  it("handles CRLF line endings", () => {
    expect(parseQaFile("a", "# QA: A\r\n- [ ] x\r\n").tasks).toHaveLength(1);
  });
});

describe("gate 1: QA attached", () => {
  it("fails when the PR has no QA file", () => {
    expect(checkQaAttached([]).ok).toBe(false);
  });

  it("ignores files outside qa/pending and the README", () => {
    expect(checkQaAttached([file("qa/done/a.md", "# QA: A\n- [ ] x"), file("qa/pending/README.md", "- [ ] x")]).ok).toBe(
      false,
    );
  });

  it("passes with a titled file that has an unchecked task", () => {
    expect(checkQaAttached([file("qa/pending/a.md", "# QA: A\n- [ ] works")]).ok).toBe(true);
  });

  it("fails when the file has no title", () => {
    expect(checkQaAttached([file("qa/pending/a.md", "- [ ] works")]).ok).toBe(false);
  });

  it("fails when every task is already checked", () => {
    expect(checkQaAttached([file("qa/pending/a.md", "# QA: A\n- [x] works")]).ok).toBe(false);
  });
});

describe("gate 2: QA complete", () => {
  it("passes with no pending files", () => {
    expect(checkQaComplete([]).ok).toBe(true);
  });

  it("fails while any task is unchecked, and names it", () => {
    const r = checkQaComplete([file("qa/pending/a.md", "# QA: A\n- [x] done\n- [ ] still open")]);
    expect(r.ok).toBe(false);
    expect(r.messages.join("\n")).toContain("still open");
  });

  it("passes when everything is checked", () => {
    expect(checkQaComplete([file("qa/pending/a.md", "# QA: A\n- [x] done")]).ok).toBe(true);
  });
});

describe("newlyTicked", () => {
  it("lists tasks that changed from unchecked to checked", () => {
    expect(newlyTicked("- [ ] a\n- [ ] b\n- [x] c", "- [x] a\n- [ ] b\n- [x] c")).toEqual(["a"]);
  });
});

describe("optional sections", () => {
  const content = [
    "# QA: Feature",
    "Tested on: Windows 11, RTX 3060",
    "- [x] one",
    "- [x] two _(waived by owner: no trackpad)_",
    "",
    "## Linux (optional)",
    "Tested on: <distro, X11 or Wayland, GPU>",
    "- [ ] All steps above pass on Linux",
  ].join("\n");

  it("marks tasks under an (optional) heading and reads Tested on", () => {
    const f = parseQaFile("qa/pending/f.md", content);
    expect(f.tasks.map((t) => t.optional)).toEqual([false, false, true]);
    expect(f.sections.map((s) => [s.name, s.optional, s.testedOn])).toEqual([
      [null, false, "Windows 11, RTX 3060"],
      ["Linux", true, null],
    ]);
  });

  it("does not block gate 2", () => {
    const r = checkQaComplete([file("qa/pending/f.md", content)]);
    expect(r.ok).toBe(true);
    expect(r.messages.join("\n")).toContain("Linux (optional, does not block): not tested");
  });

  it("does not satisfy gate 1 on its own", () => {
    const onlyOptional = "# QA: F\n- [x] done\n## Linux (optional)\n- [ ] on linux\n";
    expect(checkQaAttached([file("qa/pending/f.md", onlyOptional)]).ok).toBe(false);
  });

  it("other headings stay required", () => {
    const f = parseQaFile("a", "# QA: F\n## Drawing\n- [ ] draw\n");
    expect(f.tasks[0]?.optional).toBe(false);
    expect(checkQaComplete([file("qa/pending/a.md", "# QA: F\n## Drawing\n- [ ] draw\n")]).ok).toBe(false);
  });
});

describe("qaReport", () => {
  it("says how far each platform got and on what machine", () => {
    const linuxDone = "# QA: B\n- [x] x\n## Linux (optional)\nTested on: Ubuntu 24.04, Wayland\n- [x] all pass\n";
    const report = qaReport([
      file("qa/done/a.md", "# QA: A\n- [x] one\n- [x] two _(waived by owner)_\n"),
      file("qa/done/b.md", linuxDone),
      file("qa/done/c.md", "# QA: C\n- [x] x\n## Linux (optional)\n- [x] a\n- [ ] b\n"),
    ]);
    expect(report).toContain("- **A**: Windows: 1/2 passed, 1 waived, machine not recorded. Linux: not tested.");
    expect(report).toContain("- **B**: Windows: 1/1 passed, machine not recorded. Linux: 1/1 passed, tested on Ubuntu 24.04, Wayland.");
    expect(report).toContain("- **C**: Windows: 1/1 passed, machine not recorded. Linux: 1/2 passed, 1 not done, machine not recorded.");
  });

  it("handles a release with no checklists", () => {
    expect(qaReport([])).toContain("No QA checklists in this release.");
  });
});

describe("review fixes", () => {
  it("recognises optional sections at any heading level below the title", () => {
    const f = parseQaFile("a", "# QA: F\n- [x] a\n### Linux (optional)\n- [ ] b\n");
    expect(f.tasks.map((t) => t.optional)).toEqual([false, true]);
  });

  it("still says Linux: not tested when the Linux section has no tasks", () => {
    expect(qaReport([file("qa/done/a.md", "# QA: A\n- [x] a\n## Linux (optional)\nTested on:\n")])).toContain(
      "Linux: not tested",
    );
  });
});

describe("owner code review checklists", () => {
  it("are reported as areas read, with no platform status", () => {
    const review = "# QA: Owner code review, M3b and M4\n- [x] model\n- [x] tools\n- [ ] render\n";
    const report = qaReport([file("qa/pending/code-review-m3b-m4.md", review)]);
    expect(report).toContain("- **Owner code review, M3b and M4**: Owner code review: 2/3 areas read.");
    expect(report).not.toContain("Linux:");
  });

  it("block gate 2 until every area is read", () => {
    const review = "# QA: Owner code review, M3b and M4\n- [x] model\n- [ ] render\n";
    expect(checkQaComplete([file("qa/pending/code-review-m3b-m4.md", review)]).ok).toBe(false);
  });
});

describe("1.0 needs Linux QA (gate 2)", () => {
  const linuxOpen = "# QA: F\n- [x] done\n## Linux (optional)\n- [x] works\n- [ ] the .deb\n";
  const linuxDone = "# QA: G\n- [x] done\n## Linux (optional)\n- [x] works\n- [x] the .deb (waived: no apt on Arch)\n";

  it("ignores Linux sections before 1.0", () => {
    const r = checkQaComplete([file("qa/pending/f.md", linuxOpen)], { version: "0.9.0", done: [file("qa/done/f.md", linuxOpen)] });
    expect(r.ok).toBe(true);
  });

  it("from 1.0, blocks on an unticked Linux task in qa/done or qa/pending and names it", () => {
    const fromDone = checkQaComplete([], { version: "1.0.0", done: [file("qa/done/f.md", linuxOpen)] });
    expect(fromDone.ok).toBe(false);
    expect(fromDone.messages.join("\n")).toContain("qa/done/f.md");
    expect(fromDone.messages.join("\n")).toContain("line 5: the .deb");
    expect(checkQaComplete([file("qa/pending/f.md", linuxOpen)], { version: "1.2.3", done: [] }).ok).toBe(false);
  });

  it("from 1.0, passes when every Linux task is ticked or waived, and notes files without one", () => {
    const r = checkQaComplete([], { version: "1.0.0", done: [file("qa/done/g.md", linuxDone), file("qa/done/m0.md", "# QA: M0\n- [x] done\n")] });
    expect(r.ok).toBe(true);
    expect(r.messages.join("\n")).toContain("NOTE no Linux section");
    expect(r.messages.join("\n")).toContain("qa/done/m0.md");
  });

  it("reads the major version", () => {
    expect(needsLinuxQa("0.3.0")).toBe(false);
    expect(needsLinuxQa("1.0.0")).toBe(true);
    expect(needsLinuxQa("2.0.0-beta.1")).toBe(true);
    expect(needsLinuxQa("v1.0.0")).toBe(true);
  });
});

describe("a Linux-only checklist (the 1.0 backfill)", () => {
  const backfill = "# QA: Backfill\n## Linux (optional)\n**Group**\n- [ ] a step\n";
  it("doesn't block a release before 1.0 and says it stays pending", () => {
    const r = checkQaComplete([file("qa/pending/b.md", backfill)], { version: "0.4.0", done: [] });
    expect(r.ok).toBe(true);
    expect(r.messages.join("\n")).toContain("stays here until they're ticked");
  });
  it("blocks 1.0 until ticked", () => {
    expect(checkQaComplete([file("qa/pending/b.md", backfill)], { version: "1.0.0", done: [] }).ok).toBe(false);
  });
});
