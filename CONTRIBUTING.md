# Contributing to Nostrlish

Thank you for helping with Nostrlish. This guide explains how to report a problem, set up the project, test a change
in Obsidian and send it as a pull request.

## Questions, problems and ideas

[Open an issue](https://github.com/threenine/nostrlish/issues) to report a bug, ask a question or suggest a feature.
For a bug, say which versions of Nostrlish and Obsidian you use, which signer you use, what you did and what happened.

A typo or a small, clear fix can go straight to a pull request. For anything bigger, open an issue first and agree the
approach there, so your time is not spent on a change that does not fit.

## Setting up

You need [Node.js](https://nodejs.org) at the version in [`.nvmrc`](.nvmrc) and Git.

```bash
git clone https://github.com/threenine/nostrlish.git
cd nostrlish
npm ci
npm run dev
```

`npm ci` installs the exact dependencies in `package-lock.json`. `npm run dev` builds `main.js` and rebuilds it each
time you save a file.

## Trying a change in Obsidian

Use a vault kept for testing, not the vault you write in.

1. Create the folder `<test vault>/.obsidian/plugins/obstrlish/`.
2. Link `main.js`, `manifest.json` and `styles.css` from your clone into that folder, so the vault always loads the
   latest build. If you copy them instead, copy `main.js` again after every rebuild.
3. In Obsidian, open the test vault and enable Nostrlish under **Settings → Community plugins**.
4. After each rebuild, turn Nostrlish off and on again, or run **Reload app without saving** from the command palette.

Nostrlish signs through a NIP-46 remote signer: an app that holds a private key and signs on its behalf. Test with an
identity made for testing, in a signer you control. Never use a private key (`nsec`) or signer connection for an
identity you care about, because a test can publish to that identity's relays.

## Tests

The unit tests in [`tests/`](tests) use [Vitest](https://vitest.dev) and cover the logic that does not need Obsidian:
event builders, signer handling, relay lists, drafts and settings. Add or update tests whenever you change behaviour.

Anything that needs Obsidian or a real signer is checked by hand in a test vault. Say in your pull request what you
tried.

## Before you open a pull request

Run the same checks as the `build` job that runs on every pull request:

```bash
npm run lint
npm test
npm run build
```

All three must pass before a pull request can be merged.

If your change adds, moves or weakens a security control, update its row in the
[threat model](docs/threat-model.md) in the same pull request. It lists what Nostrlish protects, where each control
is enforced and tested, and what is accepted.

## Pull requests

- Branch from `master` and open the pull request against `master`.
- Give the pull request a [Conventional Commits](https://www.conventionalcommits.org) title, such as
  `fix: keep the summary when a note has no title` or `docs: explain image uploads`. Pull requests are squash merged,
  so the title becomes the commit on `master`, and release-please reads it to choose the next version and write the
  changelog.
- Mark a breaking change with `!` in the title (`feat!: ...`) or a `BREAKING CHANGE:` line in the description.
- Do not edit `CHANGELOG.md` or the versions in `package.json` or `manifest.json`. Releases update them.
- If your change raises `minAppVersion` in `manifest.json`, add an entry for the upcoming version to `versions.json` in
  the same pull request.
- Describe what changed and why, link the issue (`Fixes #123`), and list what you tested.

A code owner reviews pull requests from contributors, and all review conversations must be resolved before a pull
request is merged. [RELEASING.md](RELEASING.md) has the full branch rules, including how the owner merges their own
pull requests, and explains how releases are made.

## Licence

Nostrlish is released under the [MIT licence](LICENSE). By contributing, you agree that your contribution is released
under the same licence.
