# Security Policy

## Supported versions

Only the latest code on the `main` branch receives security fixes.

## Reporting a vulnerability

**Do not open a public issue or pull request for a security problem.**

Report it privately using GitHub's private vulnerability reporting:
**Security tab → Report a vulnerability** on this repository.

Please include:

- A description of the issue and its impact
- Steps to reproduce, or a proof of concept
- The affected file(s), commit, or version

You can expect an acknowledgement within 7 days. Confirmed issues are fixed on a
private branch, released, and then disclosed through a GitHub Security Advisory.

## Scope notes

- `@shelbyb/daywalker-sdk` is a mandatory licensing and authorization dependency.
  Reports that involve bypassing its checks are in scope and treated as high severity.
- Changes to authentication, licensing, or perimeter guards require maintainer review
  (see `.github/CODEOWNERS`).
