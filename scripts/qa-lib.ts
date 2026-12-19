/**
 * Pure logic for the QA gates. See docs/WORKFLOW.md.
 *
 * Gate 1 (feature -> dev):  the PR must add or change a qa/pending/*.md file
 *                           that has at least one unchecked task.
 * Gate 2 (dev -> main):     no qa/pending/*.md file may have an unchecked required task.
 *
 * Tasks under a "## ... (optional)" heading (such as "## Linux (optional)") are optional:
 * they never block a gate, but the release notes report how far they got. The exception
 * is version 1.0 and later: every checklist's Linux section, in qa/done too, must be ticked. A
 * "Tested on: ..." line records the machine a section was checked on.
 */

export const PENDING_DIR = "qa/pending/";
export const DONE_DIR = "qa/done/";

export interface QaTask {
  line: number;
  text: string;
  done: boolean;
  /** Under a "(optional)" heading: never blocks a gate. */
  optional: boolean;
}

export interface QaSection {
  /** The "## " heading, without the "(optional)" marker; null for the required part at the top. */
  name: string | null;
  optional: boolean;
  /** The "Tested on:" value, or null when missing or still the template placeholder. */
  testedOn: string | null;
  tasks: QaTask[];
}

export interface QaFile {
  path: string;
  title: string | null;
  tasks: QaTask[];
  sections: QaSection[];
}

const TASK_RE = /^\s*[-*]\s+\[( |x|X)\]\s+(.*\S)\s*$/;
const TITLE_RE = /^#\s+QA:\s*(.+?)\s*$/;
const HEADING_RE = /^#{2,6}\s+(.+?)\s*$/;
const OPTIONAL_RE = /\s*\(optional\)\s*/i;
const TESTED_ON_RE = /^\s*(?:\*\*)?Tested on:(?:\*\*)?\s*(.*?)\s*$/i;
const WAIVED_RE = /\(waived\b/i;

export function parseQaFile(path: string, content: string): QaFile {
  let title: string | null = null;
  const tasks: QaTask[] = [];
  let section: QaSection = { name: null, optional: false, testedOn: null, tasks: [] };
  const sections = [section];
  content.split(/\r?\n/).forEach((raw, i) => {
    const t = TITLE_RE.exec(raw);
    if (t && title === null) title = t[1] ?? null;
    const h = HEADING_RE.exec(raw);
    if (h) {
      const heading = h[1] ?? "";
      const optional = OPTIONAL_RE.test(heading);
      section = { name: heading.replace(OPTIONAL_RE, " ").trim(), optional, testedOn: null, tasks: [] };
      sections.push(section);
      return;
    }
    const on = TESTED_ON_RE.exec(raw);
    if (on) {
      const value = on[1] ?? "";
      section.testedOn = value === "" || value.startsWith("<") ? null : value;
      return;
    }
    const m = TASK_RE.exec(raw);
    if (m) {
      const task = { line: i + 1, text: m[2] ?? "", done: m[1] !== " ", optional: section.optional };
      tasks.push(task);
      section.tasks.push(task);
    }
  });
  return { path, title, tasks, sections };
}

/** Required tasks not yet ticked: the ones that block a release. */
export function openRequired(f: QaFile): QaTask[] {
  return f.tasks.filter((t) => !t.done && !t.optional);
}

export function isPendingQaPath(path: string): boolean {
  return path.startsWith(PENDING_DIR) && path.endsWith(".md") && !path.endsWith("README.md");
}

export interface GateResult {
  ok: boolean;
  messages: string[];
}

/** Gate 1. `changed` = files added or modified by the PR, with their new contents. */
export function checkQaAttached(changed: { path: string; content: string }[]): GateResult {
  const qaFiles = changed.filter((f) => isPendingQaPath(f.path)).map((f) => parseQaFile(f.path, f.content));
  const messages: string[] = [];

  if (qaFiles.length === 0) {
    return {
      ok: false,
      messages: [
        `This PR adds no QA tasks. Add a file under ${PENDING_DIR} (see qa/TEMPLATE.md),`,
        `or label the PR "no-qa" if it changes nothing a person could test (docs, CI only).`,
      ],
    };
  }

  let ok = true;
  for (const f of qaFiles) {
    const open = openRequired(f).length;
    if (!f.title) {
      ok = false;
      messages.push(`${f.path}: missing a "# QA: <feature>" title line.`);
    }
    if (open === 0) {
      ok = false;
      messages.push(
        `${f.path}: has no unchecked required "- [ ]" tasks. New QA tasks start unchecked, and optional sections don't count.`,
      );
    } else {
      messages.push(`${f.path}: ${open} QA task(s) attached.`);
    }
  }
  return { ok, messages };
}

/** True for versions from 1.0 on, which need Linux QA too (docs/WORKFLOW.md). */
export function needsLinuxQa(version: string): boolean {
  const major = Number(/^v?(\d+)\./.exec(version)?.[1] ?? NaN);
  return major >= 1;
}

/** Tasks under a Linux heading not yet ticked (a waived task is ticked with its reason). */
export function openLinux(f: QaFile): QaTask[] {
  return f.sections.filter((s) => /linux/i.test(s.name ?? "")).flatMap((s) => s.tasks.filter((t) => !t.done));
}

/**
 * Gate 2. `pending` = every file currently under qa/pending/. From version 1.0 on (`version`),
 * `done` (every file under qa/done/) and `pending` must also have their Linux sections ticked.
 */
export function checkQaComplete(
  pending: { path: string; content: string }[],
  opts: { version?: string; done?: { path: string; content: string }[] } = {},
): GateResult {
  const files = pending.filter((f) => isPendingQaPath(f.path)).map((f) => parseQaFile(f.path, f.content));
  const messages: string[] = [];
  let ok = true;
  const linux = opts.version !== undefined && needsLinuxQa(opts.version);
  if (linux) {
    const done = (opts.done ?? []).filter((f) => f.path.endsWith(".md") && !f.path.endsWith("README.md"));
    const all = [...done.map((f) => parseQaFile(f.path, f.content)), ...files];
    const blocking = all.filter((f) => openLinux(f).length > 0);
    if (blocking.length > 0) {
      ok = false;
      messages.push(`Version ${opts.version} needs Linux QA too: ${blocking.length} checklist(s) have unticked Linux tasks.`);
      for (const f of blocking) {
        messages.push(`${f.path}:`);
        for (const t of openLinux(f)) messages.push(`  line ${t.line}: ${t.text}`);
      }
    }
    const without = all.filter((f) => !isCodeReview(f) && !f.sections.some((s) => /linux/i.test(s.name ?? "")));
    if (without.length > 0) {
      messages.push(`NOTE no Linux section (from before the Linux builds; see qa/pending/linux-backfill-1-0.md): ${without.map((f) => f.path).join(", ")}`);
    }
  }

  for (const f of files) {
    const open = openRequired(f);
    if (open.length > 0) {
      ok = false;
      messages.push(`${f.path}: ${open.length} unchecked QA task(s):`);
      for (const t of open) messages.push(`  line ${t.line}: ${t.text}`);
    } else {
      const required = f.tasks.filter((t) => !t.optional).length;
      if (required === 0 && openLinux(f).length > 0) messages.push(`${f.path}: Linux tasks only; it stays here until they're ticked.`);
      else messages.push(`${f.path}: all ${required} required task(s) checked. Move it to ${DONE_DIR}.`);
    }
    for (const s of f.sections.filter((x) => x.optional && x.tasks.length > 0)) {
      const blocks = linux && /linux/i.test(s.name ?? "");
      messages.push(`  ${s.name} (${blocks ? "required from 1.0" : "optional, does not block"}): ${sectionStatus(s)}`);
    }
  }
  if (ok) messages.unshift(`QA complete: ${files.length} pending file(s), no unchecked required tasks${linux ? ", Linux QA complete" : ""}.`);
  return { ok, messages };
}

/** "7/7 passed (2 waived), tested on Windows 11" or "not tested". */
export function sectionStatus(s: QaSection): string {
  const done = s.tasks.filter((t) => t.done);
  if (done.length === 0) return "not tested";
  const waived = done.filter((t) => WAIVED_RE.test(t.text)).length;
  let out = `${done.length - waived}/${s.tasks.length} passed`;
  if (waived) out += `, ${waived} waived`;
  if (done.length < s.tasks.length) out += `, ${s.tasks.length - done.length} not done`;
  out += s.testedOn ? `, tested on ${s.testedOn}` : ", machine not recorded";
  return out;
}

/**
 * The QA section of the release notes: for each checklist the release ships, how far the
 * required (Windows) and optional (e.g. Linux) checks got, and on what machine.
 */
export function qaReport(files: { path: string; content: string }[]): string {
  const parsed = files.filter((f) => f.path.endsWith(".md") && !f.path.endsWith("README.md")).map((f) => parseQaFile(f.path, f.content));
  const lines = ["## QA", ""];
  if (parsed.length === 0) {
    lines.push("No QA checklists in this release.");
    return lines.join("\n") + "\n";
  }
  lines.push(
    "Each feature is checked by hand on Windows before release. Linux checks are optional:",
    "a Linux build marked \"not tested\" has passed the automated tests only.",
    "",
  );
  for (const f of parsed) {
    if (isCodeReview(f)) {
      const done = f.tasks.filter((t) => t.done).length;
      lines.push(`- **${f.title ?? f.path}**: Owner code review: ${done}/${f.tasks.length} areas read.`);
      continue;
    }
    const parts: string[] = [];
    const required = f.sections.filter((s) => !s.optional && s.tasks.length > 0);
    if (required.length > 0) {
      const merged: QaSection = {
        name: "Windows",
        optional: false,
        testedOn: required.find((s) => s.testedOn)?.testedOn ?? null,
        tasks: required.flatMap((s) => s.tasks),
      };
      parts.push(`Windows: ${sectionStatus(merged)}`);
    }
    for (const s of f.sections.filter((x) => x.optional && x.tasks.length > 0)) parts.push(`${s.name}: ${sectionStatus(s)}`);
    if (!f.sections.some((s) => s.optional && s.tasks.length > 0 && /linux/i.test(s.name ?? ""))) parts.push("Linux: not tested");
    lines.push(`- **${f.title ?? f.path}**: ${parts.join(". ")}.`);
  }
  return lines.join("\n") + "\n";
}

/** An owner code review checklist ("# QA: Owner code review, ..."): reported as areas read, not per platform. */
export function isCodeReview(f: QaFile): boolean {
  return /^Owner code review\b/i.test(f.title ?? "");
}

/**
 * Lists tasks that went from unchecked to checked between two versions of a file,
 * so reviewers can see who ticked what. (Agents must never tick QA boxes.)
 */
export function newlyTicked(before: string, after: string): string[] {
  const was = new Set(parseQaFile("", before).tasks.filter((t) => !t.done).map((t) => t.text));
  return parseQaFile("", after)
    .tasks.filter((t) => t.done && was.has(t.text))
    .map((t) => t.text);
}
