/**
 * CLI for the QA gates, run by .github/workflows/qa-gates.yml.
 *
 *   tsx scripts/qa-check.ts attached --base <git-ref>   # gate 1: feature -> dev
 *   tsx scripts/qa-check.ts complete                    # gate 2: dev -> main
 *   tsx scripts/qa-check.ts report [--since <git-ref>]  # QA section of the release notes
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkQaAttached, checkQaComplete, DONE_DIR, isPendingQaPath, newlyTicked, PENDING_DIR, qaReport, type GateResult } from "./qa-lib";

function git(...args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function report(title: string, r: GateResult): never {
  const lines = [`## ${title}: ${r.ok ? "passed" : "FAILED"}`, "", ...r.messages.map((m) => `    ${m}`)];
  console.log(lines.join("\n"));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) execFileSync("sh", ["-c", `cat >> "${summary}"`], { input: lines.join("\n") + "\n" });
  process.exit(r.ok ? 0 : 1);
}

function attached(): never {
  const base = arg("--base");
  if (!base) throw new Error("--base <ref> is required");
  const changed = git("diff", "--name-only", "--diff-filter=AM", `${base}...HEAD`)
    .split("\n")
    .filter(isPendingQaPath)
    .map((path) => ({ path, content: readFileSync(path, "utf8") }));

  const result = checkQaAttached(changed);

  // Surface any boxes ticked in this PR so a reviewer can confirm a person did it.
  for (const f of changed) {
    let before = "";
    try {
      before = git("show", `${base}:${f.path}`);
    } catch {
      /* new file */
    }
    for (const t of newlyTicked(before, f.content)) result.messages.push(`NOTE ticked in this PR: ${f.path}: ${t}`);
  }
  report("QA tasks attached", result);
}

function readDir(dir: string): { path: string; content: string }[] {
  return existsSync(dir)
    ? readdirSync(dir).map((name) => {
        const path = join(dir, name).replace(/\\/g, "/");
        return { path, content: readFileSync(path, "utf8") };
      })
    : [];
}

function complete(): never {
  // From 1.0 on, Linux QA is required too, in qa/done as well (docs/WORKFLOW.md).
  const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
  report("QA complete", checkQaComplete(readDir(PENDING_DIR), { version, done: readDir(DONE_DIR) }));
}

/**
 * The checklists this release ships, as Markdown on stdout: those whose file name was under
 * neither qa/done nor qa/pending at `since` (the previous release), so a checklist moved
 * from pending to done, or edited, after it shipped is not listed again. With no ref,
 * every checklist.
 */
function releaseNotes(): void {
  const since = arg("--since");
  const name = (p: string) => p.slice(p.lastIndexOf("/") + 1);
  const shipped = new Set(
    since
      ? git("ls-tree", "-r", "--name-only", since, "--", "qa/done", "qa/pending")
          .split("\n")
          .filter(Boolean)
          .map(name)
      : [],
  );
  const files = git("ls-files", "qa/done", "qa/pending")
    .split("\n")
    .filter((p) => p.endsWith(".md") && existsSync(p) && !shipped.has(name(p)))
    .map((path) => ({ path, content: readFileSync(path, "utf8") }));
  process.stdout.write(qaReport(files));
}

const cmd = process.argv[2];
if (cmd === "attached") attached();
else if (cmd === "complete") complete();
else if (cmd === "report") releaseNotes();
else {
  console.error("usage: qa-check.ts attached --base <ref> | complete | report [--since <ref>]");
  process.exit(2);
}
