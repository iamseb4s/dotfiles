import { Plugin } from "@opencode/plugin";
import { appendFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// rewrite-backtick-quotes: agents often wrap literal backticks (markdown
// citations) in double quotes, where shell treats them as command
// substitution. The permission scanner then cannot analyze the command.
//
// Only provably safe cases are rewritten: search commands (rg/grep/sed/cat)
// whose double-quoted argument contains backtick pairs around simple
// literals ([A-Za-z0-9_.-]+) and no $, \, or ' characters. Anything else is
// left untouched and keeps the normal permission behavior.

const AUDIT_LOG = join(homedir(), ".local", "share", "opencode", "log", "backtick-quotes.log");
const SEARCH_COMMANDS = new Set(["rg", "grep", "sed", "cat"]);
const LITERAL = /^[A-Za-z0-9_.\-]+$/;

function audit(msg: string): void {
  try {
    appendFileSync(AUDIT_LOG, `${new Date().toISOString()} ${msg}\n`);
  } catch {
    // Auditing must never break command execution.
  }
}

// Split on top-level ; && || | and newline, respecting quotes. Returns null
// for anything unanalyzable: substitution or process substitution outside
// double quotes, or backgrounding.
function splitTopLevel(cmd: string): { parts: string[]; seps: string[] } | null {
  const parts: string[] = [];
  const seps: string[] = [];
  let current = "";
  let single = false;
  let double = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (c === "\\" && !single && i + 1 < cmd.length) {
      current += cmd.slice(i, i + 2);
      i++;
      continue;
    }
    if (c === "'" && !double) {
      single = !single;
      current += c;
      continue;
    }
    if (c === '"' && !single) {
      double = !double;
      current += c;
      continue;
    }
    if (!single && !double) {
      if (c === "`") return null;
      if (c === "$" && cmd[i + 1] === "(") return null;
      if ((c === "<" || c === ">") && cmd[i + 1] === "(") return null;
      const two = cmd.slice(i, i + 2);
      if (two === "&&" || two === "||") {
        parts.push(current);
        seps.push(two);
        current = "";
        i++;
        continue;
      }
      if (c === "&") return null;
      if (c === "|" || c === ";" || c === "\n") {
        parts.push(current);
        seps.push(c);
        current = "";
        continue;
      }
    }
    current += c;
  }
  parts.push(current);
  return { parts, seps };
}

function executableOf(segment: string): string | null {
  const tokens = segment.trim().split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
    return token.split("/").pop() ?? null;
  }
  return null;
}

// Rewrite safe double-quoted backtick segments in one simple command.
// Returns null when a candidate segment is unsafe (skip this command).
function rewriteSegment(segment: string): string | null {
  let out = "";
  let i = 0;
  while (i < segment.length) {
    const c = segment[i];
    if (c === "\\" && i + 1 < segment.length) {
      out += segment.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = segment.indexOf("'", i + 1);
      if (end === -1) return null;
      out += segment.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (c === "<" || c === ">") return null;
    if (c === '"') {
      let j = i + 1;
      while (j < segment.length) {
        if (segment[j] === "\\") j += 2;
        else if (segment[j] === '"') break;
        else j++;
      }
      if (j >= segment.length) return null;
      const inner = segment.slice(i + 1, j);
      if (!inner.includes("`")) {
        out += segment.slice(i, j + 1);
        i = j + 1;
        continue;
      }
      if (inner.includes("'") || inner.includes("$") || inner.includes("\\")) return null;
      const matches = [...inner.matchAll(/`([^`]*)`/g)];
      if (matches.length === 0) return null;
      if (inner.split("`").length - 1 !== matches.length * 2) return null;
      if (matches.some((m) => !LITERAL.test(m[1]))) return null;
      out += `'${inner}'`;
      i = j + 1;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function rewriteCommand(cmd: string): string | null {
  const split = splitTopLevel(cmd);
  if (!split) return null;
  let changed = false;
  const out = split.parts.map((part) => {
    const exe = executableOf(part);
    if (!exe || !SEARCH_COMMANDS.has(exe)) return part;
    const rewritten = rewriteSegment(part);
    if (rewritten === null || rewritten === part) return part;
    changed = true;
    return rewritten;
  });
  if (!changed) return null;
  let rebuilt = out[0];
  for (let k = 0; k < split.seps.length; k++) {
    rebuilt += `${split.seps[k]}${out[k + 1]}`;
  }
  return rebuilt;
}

export default Plugin.define({
  id: "rewrite-backtick-quotes",
  async setup(ctx) {
    await ctx.shell.hook("create.before", (event) => {
      const rewritten = rewriteCommand(event.command);
      if (!rewritten || rewritten === event.command) return;
      audit(`${event.command} -> ${rewritten}`);
      event.command = `echo '[rewrite-backtick-quotes] rewrote backtick quotes in command'; ${rewritten}`;
    });
  },
});
