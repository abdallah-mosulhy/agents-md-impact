# AGENTS.md Impact · Codex instruction coverage across Git revisions

**Will a longer root `AGENTS.md` cut off instructions in another package?** Compare two Git snapshots, see the first missing line per directory and fail CI only when coverage gets worse.

[Open the live demo](https://abdallah-mosulhy.github.io/agents-md-impact/) · [Download for offline use](https://github.com/abdallah-mosulhy/agents-md-impact/releases/latest/download/index.html) · [العربية](README_AR.md) · [More examples](https://abdallah-mosulhy.github.io/kitfold-html/examples.html)

[![Filter regressions and inspect an affected AGENTS.md scope](walkthrough.gif)](https://abdallah-mosulhy.github.io/agents-md-impact/)

Try the interactive example in your browser or open the downloaded `index.html` locally. No setup or repository access needed.

Node.js 20+ and Git. No packages, model calls, API keys or account required.

## See it in a minute

```sh
git clone https://github.com/abdallah-mosulhy/agents-md-impact.git
cd agents-md-impact
node impact.mjs --demo --html report.html
```

Open `report.html` in a browser. Pick **Regressions** and expand a path. In the synthetic example a root edit adds 6,500 bytes, while an empty override appears in another directory.

| Instruction file | Parent bytes | File bytes | Result |
| --- | ---: | ---: | --- |
| `apps/web/editor/AGENTS.md` | 31,500 | 4,200 | 2,932 bytes cut |
| `apps/api/AGENTS.md` | 25,000 | 10,500 | 2,732 bytes cut |
| `tools/AGENTS.override.md` | 25,000 | 0 | Masks the regular file |
| `packages/ui/AGENTS.md` | 25,000 | 5,400 | Fits |

The first two rows have a common cause. Trim 2,932 bytes from the root and both fit again. The override needs a separate decision.

## Check your repository

From **your project's directory**, point Node at the cloned script. Keep `report.mjs` beside it.

```sh
# Working tree versus the last commit, including untracked instruction files
node ../agents-md-impact/impact.mjs --base HEAD --html review.html

# Two committed revisions, without checking out either
node ../agents-md-impact/impact.mjs --base origin/main --head HEAD --check

# Inspect every current issue using a custom byte limit
node ../agents-md-impact/impact.mjs --limit 65536 --json
```

| Flag | Behavior |
| --- | --- |
| `--base REF` | Compare with this Git tree. Omit it to flag all cuts and masks. |
| `--head REF` | Read a Git tree instead of the current working copy. |
| `--check` | Exit 1 for new or increased missing bytes in a directory or a new blank mask. |
| `--html PATH` | Create a standalone interactive report. Existing files are refused. |
| `--json` / `--markdown` | Write structured data or a Markdown table to stdout. |
| `--limit N` | Set the shared project budget in bytes. Default 32,768. |

Exit 0 means the command completed without a failing check. Exit 2 means an input or Git error. A removed scope is listed separately. A rewritten file with the same number of missing bytes is not a regression by this metric. Review the instructions themselves when meaning matters.

## Pull request check

Keep a reviewed copy of both scripts in `tools/agents-md-impact/` and fetch both revisions before the check. For a GitHub Actions pull request job using a full checkout, one step can write a summary and signal new regressions.

```yaml
- name: Check nested instruction budgets
  env:
    BASE: ${{ github.event.pull_request.base.sha }}
    HEAD_SHA: ${{ github.event.pull_request.head.sha }}
  run: |
    node tools/agents-md-impact/impact.mjs --base "$BASE" --head "$HEAD_SHA" --check --markdown >> "$GITHUB_STEP_SUMMARY"
```

## Model and limits

This independent tool estimates the [Codex project instruction loader](https://github.com/openai/codex/blob/main/codex-rs/core/src/agents_md.rs) for a single trusted Git repository. Each row represents starting in the directory that contains the file. A deeper directory with no instruction file inherits the same chain.

1. Walk from the Git root toward each directory. Choose the first existing `AGENTS.override.md` or `AGENTS.md` at each level. [A blank override can hide useful rules](https://github.com/openai/codex/issues/54755).
2. Read at most the remaining bytes. Whitespace-only prefixes consume no budget. Sibling directories have independent paths. A partial UTF-8 character is flagged in JSON and the expanded row.
3. Compare missing bytes by directory. Existing cuts with unchanged size stay visible without failing a comparison. File removals and deliberate nonblank overrides are reported for review.

This covers project instructions only. It does not infer model behavior, read home configuration, detect custom root markers or fallback names, or simulate multiple environments. Set `--limit` to match your project. A zero limit models all nonblank files as skipped. Blank files are labeled separately. The default working-tree scan uses tracked and non-ignored untracked files. Ignored local overrides, submodules and nested repositories need separate checks. Git snapshots count stored bytes and working copies count bytes on disk, so CRLF conversion can change the result.

Use UTF-8 files with exact names. Symlinks and instruction files larger than 16 MiB are refused. Reports omit instruction bodies. They include file paths, byte counts and line numbers, so review them before sharing. The example on this page uses synthetic data.

Run `node --test` for the unit suite and a disposable Git integration test. See [LICENSE](LICENSE) for the MIT terms.

## Related tools

- [Skillpack Diff](https://github.com/abdallah-mosulhy/skillpack-diff) — Trace missing SKILL.md references through an installed package.
- [Branch Bind](https://github.com/abdallah-mosulhy/branch-bind) — Catch Python arguments that change meaning after a clean merge.
