import { Plugin } from "@opencode/plugin";

// rewrite-git-c: transparently rewrite `git -C <dir> <args>` into
// `git <args>` executed with cwd=<dir>.
//
// Why: the read-only shell allowlist covers plain `git diff|status|log|...`
// but not the `git -C` form, so every `git -C` invocation prompts (or gets
// denied). Rewriting preserves behavior while letting the plain-git rules
// apply, no matter which agent or subagent issued the command.
//
// Compound commands (&&, ||, ;) are left untouched on purpose: a chain can
// mix directories, and rewriting only part of it would change semantics.
// Those keep the previous behavior (a permission prompt).

const GIT_C = /^git -C ("[^"]+"|'[^']+'|\S+) ([\s\S]+)$/;
const CHAIN = /(&&|\|\||;|\n)/;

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

export default Plugin.define({
  id: "rewrite-git-c",
  async setup(ctx) {
    await ctx.shell.hook("create.before", (event) => {
      const cmd = event.command.trim();
      if (CHAIN.test(cmd)) return;
      const m = cmd.match(GIT_C);
      if (!m) return;
      const cwd = stripQuotes(m[1]);
      const rewritten = `git ${m[2]}`;
      console.log(`[rewrite-git-c] ${cmd} -> (cwd=${cwd}) ${rewritten}`);
      event.cwd = cwd;
      event.command = rewritten;
    });
  },
});
