# Contributing to Sonalyze

Thanks for helping. This repository is public, so the rules below protect the
integrity of `main`.

## Ground rules

1. **No direct commits to `main`.** All changes land through a pull request.
2. **Every commit must be signed** and verified by GitHub (SSH or GPG signing).
   Configure signing with [GitHub's guide](https://docs.github.com/en/authentication/managing-commit-signature-verification).
3. **The owner is the only contributor.** No AI tool may appear as an author, committer,
   or `Co-authored-by` on any commit or pull request, including Claude, Junie, Cursor,
   Gemini, Copilot, Codex, ChatGPT, and Devin. Bot accounts such as `dependabot[bot]` are allowed.
   AI tools may assist, but the owner is accountable for all code.
4. **Pull requests need passing checks.** The `build-and-test` and `commit-policy`
   checks must be green before merge.
5. **Keep the Daywalker SDK intact.** `@shelbyb/daywalker-sdk` must stay pinned to
   `0.18.1` and its guards must not be removed, stubbed, or bypassed. See `AGENTS.md`.

## Merging

- Repository maintainers may merge their own pull requests once checks pass.
- Force-pushes and branch deletion on `main` are blocked.
- Pull requests are merged with **squash merge only**, so `main` stays linear and
  GitHub signs the resulting commit.

## Dependency updates

- Routine minor and patch updates are grouped into a single pull request.
- Major-version updates get a separate pull request so their breaking changes can be
  reviewed on their own.
- Dependabot is configured in `.github/dependabot.yml`.

## Local checks

```bash
npm ci
npm run validate
```

The pre-commit hook in `.githooks/` runs typecheck, lint, format, and tests.

## Applying repository protection

The `main` branch ruleset is kept in `.github/rulesets/protect-main.json`. A repository
admin applies it with:

```bash
gh api -X POST repos/Shelbyb/sonalyze/rulesets --input .github/rulesets/protect-main.json
```

Add the `commit-policy` status check to that ruleset after the policy pull request has
merged, so the check exists on `main` and on every open pull request.
