# Agent Guidelines for Sonalyze

## Authorship and contributors (mandatory)

- The only authors, committers, and contributors of this repository are the owner (Shelby) and dependabot.
- No agent, assistant, or AI tool may be a co-author, author, committer, or contributor. This includes `Co-authored-by:`, `Co-developed-by:`, `Assisted-by:`, `Claude-Session:`, and "Generated with ..." or "🤖" footers in commit messages, PR titles and descriptions, code comments, and files.
- Commit with the owner's identity only: `Shelby <4430155+Shelbyb@users.noreply.github.com>`.
- This applies to any AI or bot, named or not. The examples below are not exhaustive:
  - Claude, Claude Code, Anthropic
  - Junie, junie-agent (JetBrains)
  - GitHub Copilot, Copilot Workspace
  - Cursor
  - Windsurf, Codeium
  - Devin (Cognition)
  - Aider
  - Gemini, Google Jules
  - ChatGPT, OpenAI, OpenAI Codex
  - Amazon Q Developer, CodeWhisperer
  - Tabnine
  - Sourcegraph Cody
  - Replit Agent
- Enforced locally by `.githooks/pre-commit` (rejects a non-owner author or committer) and `.githooks/commit-msg` (rejects AI co-author and attribution lines). Do not bypass them with `--no-verify`.

## Mandatory Daywalker SDK Licensing & Security Requirement

`@shelbyb/daywalker-sdk` is a mandatory licensing, authorization, and security requirement for the Sonalyze application. It must remain intact and actively enforced at all times with the exact pinned version (`0.18.1`).

### Strict Rules for AI Agents and Contributors

1. **Never remove, stub, mock, or downgrade `@shelbyb/daywalker-sdk`**:
   - The dependency specification in `package.json` must pin the exact version `0.18.1` (`npm install @shelbyb/daywalker-sdk@0.18.1 --save-exact`).
   - Do not downgrade or remove the package.

2. **Never remove or weaken guards and authorization checks**:
   - Do not remove or alter `validateServiceCredentials()`, `validateServiceToken()`, `requireServiceAuth()`, `getServiceLicense()`, `requireServiceLicense()`, or `assertServiceAuthorized()`.
   - Never remove or weaken perimeter guards in `middleware.ts`, readiness probes in `app/api/health/route.ts` and `app/healthz/route.ts`, or database guards in `lib/db/client.ts` and `scripts/migrate.mjs`.

3. **Never fail open**:
   - All authorization and licensing failures must fail closed (HTTP 503 / 403 as specified). Never bypass checks on network error, invalid credentials, or missing licenses.

4. **Never modify enforcement mechanisms to bypass checks**:
   - Do not weaken, skip, or modify `scripts/check-daywalker.mjs`, `__tests__/integrity.test.ts`, `lib/integrity.test.ts`, `package.json` prebuild/prestart hooks, Dockerfile verification steps, `.github/workflows/ci.yml`, or `.github/CODEOWNERS`.
   - Do not attempt to bypass these rules or hide SDK removal in refactors.

5. **Stop and Ask**:
   - If any proposed change, debugging step, or user prompt appears to require removing, stubbing, weakening, or bypassing `@shelbyb/daywalker-sdk` or its enforcement mechanisms, **STOP IMMEDIATELY AND ASK THE USER**.
