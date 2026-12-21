# Releasing Nostrlish

Nostrlish is released by [release-please](https://github.com/googleapis/release-please) through
`.github/workflows/release.yml`, the same process as the other threenine.io products. There is no
manual release step. Do not push tags by hand.

## How it works

1. Every merge to `master` runs release-please. Merge only reviewed pull requests.
2. If the commits since the last release include a `feat`, `fix`, `perf` or breaking change,
   release-please opens or updates one **release PR** titled `chore(release): <version>`. It:
   - bumps `version` in `package.json`, `package-lock.json` and `manifest.json`
   - adds the new section to `CHANGELOG.md`

   With no qualifying commits, no PR is opened and nothing is released.
3. Merging the release PR is what releases. On that merge the same workflow:
   - creates the tag `<version>` and a **draft** GitHub release
   - builds that exact commit with the Node version in `.nvmrc`
   - checks that the tag, `package.json` and `manifest.json` all show the same version
   - attests `main.js`, `manifest.json` and `styles.css` (see [Verifying a release](#verifying-a-release))
   - attaches those three files to the draft, then publishes it as the latest release. Obsidian
     downloads only those three, so nothing else is attached.
   - closes the milestone named after the version, if there is one
4. A `concurrency` group (`obstrlish-release`) queues runs, so simultaneous merges cannot create
   duplicate tags or releases.

## Branch rules

`master` is protected by one repository ruleset, **Protect master**. There is no classic branch
protection, so the ruleset is the only place the rules live (Settings → Rules → Rulesets).

- **No direct pushes.** Every change reaches `master` through a pull request.
- **`build` must pass** on a branch that is up to date with `master`. It is the `build` job in
  `.github/workflows/build.yml`. The Release workflow keeps the release PR up to date itself: see
  [Reviewing a release PR](#reviewing-a-release-pr).
- **One approving review, from a code owner.** `.github/CODEOWNERS` names the owners. A new push
  dismisses earlier approvals.
- **Conversations must be resolved** before merging.
- **Linear history, squash merges only.** Merge commits and rebase merges are turned off. The
  squash commit takes its title from the pull request title and its message from the pull request
  description, so each pull request becomes one conventional commit on `master`.
- **No force pushes to `master`, and it cannot be deleted.**
- **Merged branches are deleted** automatically.

Repository admins can bypass the ruleset. The owner uses this to merge their own pull requests,
because GitHub does not let an author approve their own work. The bypass covers every rule, so
GitHub would also accept a direct push to `master` from an admin: do not use it for that. All
changes, the owner's included, go through a pull request with a passing `build`. Pull requests
from Dependabot and outside contributors need the owner's approval.

## Obsidian rules

- **Tags have no `v` prefix** (`include-v-in-tag: false`). Obsidian downloads the release whose
  tag equals the `version` in `manifest.json` exactly, so `0.2.0` works and `v0.2.0` does not.
- **`manifest.json` on `master` is what Obsidian reads** to decide the latest version. It only
  should change only through the release PR, so it never points at a version with no release. If it is
  bumped by hand, as the 0.2.0 revive did, Obsidian reports "No release matches your manifest version"
  until a release with that tag is published.
- **`versions.json`** maps plugin versions to the oldest Obsidian version they support. release-please
  does not update it. When a change raises `minAppVersion` in `manifest.json`, add an entry for the
  upcoming version to `versions.json` in the same pull request.
- **Draft first:** the release is published only after its files are attached, so Obsidian and BRAT
  never see a release without `main.js`.

## Versioning before 1.0.0

`release-please-config.json` sets `bump-minor-pre-major: true` and
`bump-patch-for-minor-pre-major: false`:

| Commit type | Effect while the major version is `0` |
|-------------|----------------------------------------|
| `fix:` | Patch bump (`0.2.0` → `0.2.1`) |
| `feat:` | Minor bump (`0.2.0` → `0.3.0`) |
| `feat!:` or a `BREAKING CHANGE:` footer | Minor bump; moving to `1.0.0` is a deliberate `release-as` override |

release-please was bootstrapped from `0.1.4`. The first release under it, `0.2.0`, was forced with
`release-as: 0.2.0` in `release-please-config.json`, which was removed once 0.2.0 was released.
Versions now follow the table above. To force a version again, add `release-as` for one release and
remove it in the first pull request after that release, or every later release PR will try to
release the same version again.

## Commit messages

release-please reads [Conventional Commits](https://www.conventionalcommits.org/) to pick the
version and write the changelog. Use `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`,
`ci:` and so on. Pull requests are squash merged (see [Branch rules](#branch-rules)), so the pull
request title becomes the commit title on `master`: give every pull request a conventional title.
A breaking change needs `!` in the title or a `BREAKING CHANGE:` footer in the pull request
description.

Never edit `CHANGELOG.md`, the versions in `package.json` or `manifest.json`, or
`.release-please-manifest.json` by hand. If a commit was miscategorised, fix it in a follow-up
commit and let release-please regenerate the release PR.

## Reviewing a release PR

- release-please opens and updates the PR with the default `GITHUB_TOKEN`. GitHub creates a pull
  request run of **Build** for those pushes but holds it for approval, so it reports no check. The
  Release workflow starts **Build** on the release branch itself after every merge to `master`,
  which reports a `build` check on the PR's head commit. Wait for `build` to pass before merging.
- The `build` check must be on a branch that is up to date with `master` (see
  [Branch rules](#branch-rules)). A merge that changes nothing in the release PR, such as a
  `docs:`, `ci:`, `chore:` or `test:` change, leaves the release branch behind, and release-please
  does not touch it. So after every merge the Release workflow brings the release branch up to
  date with `master`, waits for the new head, and only then starts **Build**. The update adds a
  merge commit. release-please replaces it the next time it rewrites the branch, and the squash
  merge removes it.
- Each update is a new push, so it dismisses an earlier approval. Approve the release PR last,
  once `build` has passed on the up-to-date head.
- If the update fails, the Release run fails with an error. Update the branch by hand with
  `gh pr update-branch <number>`, or close and reopen the PR. Reopening starts a normal pull
  request run of **Build**, which always counts.
- If the PR still lists `build` as a missing required check, close and reopen it. (A dispatched
  run alone counting as the required check is confirmed on the first release PR that merges
  without a pull request run, and recorded on #75. If it does not count, release PRs move to a
  GitHub App token, as planned in #64.)
- The release PR's author is `github-actions`, not the owner, so the owner can approve it as code
  owner. With `build` passing and that approval, it merges without the admin bypass.
- Review the version bump and the `CHANGELOG.md` diff before merging.

## Verifying a release

Each release's `main.js`, `manifest.json` and `styles.css` have a GitHub build provenance
attestation, which proves they were built from this repository by the Release workflow. To check a
file you downloaded:

```sh
gh attestation verify main.js --repo threenine/nostrlish
```

Releases 0.2.4 to 0.5.0 were signed before the repository was renamed from `threenine/obstrlish`, so
verify them with `--repo threenine/obstrlish` instead. Releases before 0.2.4 were published without
attestations.

## Rebuilding a release

To rebuild an existing tag without changing its GitHub release, run **Release** by hand
(Actions → Release → Run workflow) with `tag` set to the existing tag, for example `0.2.0`. The
files are attested and uploaded as a workflow artifact.
