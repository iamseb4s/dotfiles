import { Plugin } from "@opencode/plugin";
import { appendFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// rewrite-git-c: transparently rewrite `git -C <dir> <args>` into
// `git <args>` executed with cwd=<dir>.
//
// Why: the read-only shell allowlist covers plain `git diff|status|log|...`
// but not the `git -C` form, so every `git -C` invocation prompts (or gets
// denied). Rewriting preserves behavior while letting the plain-git rules
// apply, no matter which agent or subagent issued the command.
//
// Safety: the rewrite only fires when the whole command is provably
// cwd-safe under a single directory — lone invocations, or chains whose
// every segment is either `git -C <same-dir> ...` or a bare
// echo/printf/true/false with no redirects, globs or substitution.
// Anything else (pipes into files, multiple dirs, dynamic evaluation,
// backgrounding) is left untouched and keeps the previous behavior
// (a permission prompt).

// Audit trail goes to a dedicated file the operator can inspect, instead of
// the server console: ~/.local/share/opencode/log/rewrite-git-c.log
const AUDIT_LOG = join(homedir(), ".local", "share", "opencode", "log", "rewrite-git-c.log");

function audit(msg: string): void {
  try {
    appendFileSync(AUDIT_LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch {
    // Auditing must never break command execution.
  }
}

const GIT_C = /^git -C ("[^"]+"|'[^']+'|\S+) ([\s\S]+)$/;
const NEUTRAL = /^(echo|printf|true|false)([\s]|$)/;
// Redirects that cannot depend on cwd: to /dev/null or fd merges.
const NULL_REDIRECT = /^(2?>>?\/dev\/null|<\s*\/dev\/null|2?>&[12]|&>\/dev\/null)/;

function stripQuotes(s: string): string {
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return s.slice(1, -1);
    }
  }
  return s;
}

type Split = { segments: string[]; separators: string[] } | null;

// Split on top-level && || ; while respecting quotes. Returns null when the
// command contains anything the rewrite cannot prove safe: command
// substitution, cwd-dependent redirects, globs or backgrounding.
function splitChain(cmd: string): Split | null {
  const segments: string[] = [];
  const separators: string[] = [];
  let current = "";
  let i = 0;
  let single = false;
  let double = false;
  const push = () => {
    segments.push(current);
    current = "";
  };
  while (i < cmd.length) {
    const c = cmd[i];
    if (c === "\\" && i + 1 < cmd.length) {
      current += cmd.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (c === "'" && !double) {
      single = !single;
      current += c;
      i++;
      continue;
    }
    if (c === '"' && !single) {
      double = !double;
      current += c;
      i++;
      continue;
    }
    if (!single && !double) {
      if (c === "`") return null;
      if (c === "$" && cmd[i + 1] === "(") return null;
      if (c === "<" || c === ">") {
        const m = cmd.slice(i).match(NULL_REDIRECT);
        if (!m) return null;
        current += m[0];
        i += m[0].length;
        continue;
      }
      if (c === "*" || c === "?" || c === "[") return null;
      const two = cmd.slice(i, i + 2);
      if (two === "&&" || two === "||") {
        push();
        separators.push(two);
        i += 2;
        continue;
      }
      if (c === ";") {
        push();
        separators.push(";");
        i++;
        continue;
      }
      if (c === "&") return null;
    }
    current += c;
    i++;
  }
  push();
  return { segments, separators };
}

function rewriteCommand(cmd: string): { cwd: string; command: string } | null {
  const split = splitChain(cmd.trim());
  if (!split) return null;
  const dirs = new Set<string>();
  const out: string[] = [];
  for (const raw of split.segments) {
    const seg = raw.trim();
    if (!seg) return null;
    const m = seg.match(GIT_C);
    if (m) {
      dirs.add(stripQuotes(m[1]));
      out.push(`git ${m[2].trim()}`);
      continue;
    }
    if (NEUTRAL.test(seg)) {
      out.push(seg);
      continue;
    }
    return null;
  }
  if (dirs.size !== 1) return null;
  let rebuilt = out[0];
  for (let k = 0; k < split.separators.length; k++) {
    rebuilt += ` ${split.separators[k]} ${out[k + 1]}`;
  }
  return { cwd: [...dirs][0], command: rebuilt };
}

export default Plugin.define({
  id: "rewrite-git-c",
  async setup(ctx) {
    await ctx.shell.hook("create.before", (event) => {
      const original = event.command.trim();
      const r = rewriteCommand(original);
      if (!r) {
        if (original.includes("git -C")) {
          audit(`skipped (unsafe chain): ${original}`);
        }
        return;
      }
      audit(`${original} -> (cwd=${r.cwd}) ${r.command}`);
      event.cwd = r.cwd;
      event.command = r.command;
    });
  },
});
