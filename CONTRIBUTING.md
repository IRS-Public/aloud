# Contributing

Thanks for your interest in aloud.

## How to contribute

1. Open an issue first for anything bigger than a typo fix. Describe the problem before the solution.
2. Fork the repo and make your change on a branch.
3. Run the checks before you open a pull request:

```bash
npm install
npm test
```

4. Open a pull request. Keep it small and focused. One change per pull request.

## Ground rules

- Keep each roadmap milestone in its own pull request. Commit completed,
  reviewable steps frequently so the work is easy to follow and recover.
- The audit logic is conservative on purpose. It never passes a screen silently. Changes that weaken that guarantee will not be merged.
- The TalkBack build is pinned to a specific commit because the speech extractors are verified against it. If you bump the pin, re-verify the extractors. See `docs/talkback.md`.
- New checks need a unit test in `test/`.
- Write docs in plain, short sentences.

## Legal

This project is in the public domain under [CC0 1.0](LICENSE). By contributing, you agree that your contributions are dedicated to the public domain under the same terms.

## Releases

The `publish` workflow (`.github/workflows/publish.yml`) publishes
`@onequbitaway/aloud` to npm when a version tag is pushed. Each published
version has a provenance statement. The statement links the version to the
commit and the workflow run that built it.

```mermaid
flowchart LR
  V[Set the version in package.json] --> C[Add the CHANGELOG.md entry]
  C --> M[Merge to main]
  M --> T[Push the tag vX.Y.Z]
  T --> W[publish workflow: npm ci, npm test]
  W --> P[npm publish with provenance]
```

To make a release:

1. Set `version` in `package.json`.
2. Add a `## X.Y.Z (YYYY-MM-DD)` entry to `CHANGELOG.md`.
3. Merge the change to `main`.
4. Push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.

The workflow stops if the tag does not match the version, if the changelog
has no entry for the version, or if a test fails.

Authentication uses npm trusted publishing. It needs no stored token. Set
it up once on npmjs.com: open the package settings, then "Trusted
Publisher", then GitHub Actions. Enter the user `onequbitaway`, the
repository `aloud` and the workflow `publish.yml`. The first release after
this setup must occur within 2 days, or the setup expires.

Trusted publishing can be set up only after the package exists. For the
first release, add a granular npm token with publish rights on
`@onequbitaway` packages only as the `NPM_TOKEN` repository secret. After
trusted publishing works, delete that secret.
