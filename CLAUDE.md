@AGENTS.md

## Claude Code

- `.claude/settings.json` denies what cannot be undone here: throwing away uncommitted work, force pushes, pushes to `develop` and `main`, tags, releases and pull requests. If the owner asked for one of these, give him the command to run.
- In a cloud session a Stop hook runs `scripts/check.sh`. If a check is wrong or needs something you cannot reach, say so instead of changing the check.
