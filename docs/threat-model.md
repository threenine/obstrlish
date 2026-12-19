# Nostrlish Threat Model

Last reviewed: 0.3.0, 15 December 2026, updated for `master` after #67 and #70.

This is the standing list of what Nostrlish protects, the threats to it, the control that answers each one, where
that control is enforced and tested, what it does not cover, and which risks are accepted and why. It started from
the control walk in the 0.3.0 security review. Each later review re-checks these rows and records its own verdicts;
this file changes when a control changes.

## What Nostrlish protects

- **The writer's private key.** It never reaches the plugin. It stays in the writer's remote signer (NIP-46).
- **The session key.** Nostrlish holds one client key for the signer connection. Whoever has it can send requests to
  the signer as Nostrlish, within the permissions the signer granted.
- **What the signer is allowed to sign.** Nostrlish asks only for what it needs, so a compromised plugin can ask for
  little more.
- **Unpublished drafts.** The text, title, summary and tags of a private draft are readable only by the writer.
- **Where articles and drafts go.** Articles go to the writer's own write relays, and drafts to their private relays
  when they have them, never to relays an attacker chose.
- **The published plugin files.** `main.js`, `manifest.json` and `styles.css` on a GitHub release are built from the
  reviewed, tagged commit.

## Trust boundaries

- **The device and Obsidian.** Trusted to run the plugin and to keep SecretStorage on the device. A compromised
  device is out of scope.
- **The synced vault.** Not trusted with secrets. Notes, `data.json` and frontmatter may be synced, backed up or
  committed anywhere.
- **The remote signer.** Trusted to hold the private key and to show the writer what it is asked to approve. Not
  trusted to return exactly what was asked: every signed event is checked.
- **Relays.** Trusted only to store and serve events. Not trusted to choose the writer's relays, to answer honestly
  about what they hold, or to ask for logins Nostrlish should sign.
- **The Blossom server.** Trusted to store images, which are public. Not trusted with anything else; its upload
  authorisation is limited to one blob for five minutes.
- **GitHub and the release pipeline.** Trusted to run the reviewed workflows. Changes reach `master` only through
  the ruleset, and releases are built and attested by `.github/workflows/release.yml`.

## Threats and controls

"Enforced at" names the file and the function or constant that does the work. "Verified by" says how the control
is checked: the test file and test where there is one, otherwise what checks it, such as nostr-tools or a review.

| Threat | Control | Enforced at | Covers | Does not cover | Verified by |
| --- | --- | --- | --- | --- | --- |
| The writer's private key is exposed through the vault or sync | No private key is accepted or stored. A key saved by a version before 0.2.0 is deleted on load and the writer is told | `migrateLegacyKey`, through `migrateSettings`, and `LEGACY_KEY_REMOVED_NOTICE` in `src/migration.ts`, called from `loadConfiguration` in `main.ts`; `SignerManager` in `src/services/signer/SignerManager.ts` signs only through a remote signer | The plugin and `data.json` | Copies of an old `data.json` in sync history, backups or Git. The README tells the writer to rotate that key | `tests/migration.test.ts`: "removes a saved nsec and flags it so the user is told" |
| The session key leaks through sync | The client key is kept in Obsidian's SecretStorage, per device. `data.json` holds only non-secret session details | `SignerManager.saveSession` and `secrets()` in `SignerManager.ts`; `secretIdFor` and `parseSession` in `src/services/signer/session.ts` | `data.json` and the synced vault, on desktop. On iOS and Android: to confirm, see below | A compromised device | `tests/session.test.ts`: "drops unknown fields, so no secret can ride along", "names the session's secret with a SecretStorage-safe id" |
| A compromised plugin signs or decrypts more than it should | Six permissions: signing limited to four kinds, articles (30023), Blossom uploads (24242), draft wraps (31234) and relay logins (22242), plus NIP-44 encrypt and decrypt. The signer approves each request | `REQUESTED_PERMS` in `session.ts` | Signing notes, messages, profile changes and any other kind | A signer that ignores the requested permissions. The NIP-44 permissions name no peer, so they are not limited to the writer's own key: a compromised plugin could ask the signer to encrypt to, or decrypt from, any key. Only the signer's policy and the writer's approval limit that, and NIP-46 has no way to ask for less. None of nsec.app, Amber, Primal or Bancwr can limit a grant to one key; all but Bancwr can ask each time, and Amber can limit a remembered choice to a content type. The README tells writers so. Accepted, see accepted risks (#72). Nostrlish itself only encrypts and decrypts with the writer's own key (`nip44EncryptToSelf`, `nip44DecryptFromSelf` in `RemoteSigner.ts`) | `tests/session.test.ts`: "asks to sign articles, Blossom uploads, drafts and relay logins, and to encrypt to the user's own key" (checks the exact list, not a key restriction), "asks for nothing that signs notes, messages or profile changes" |
| A signer returns a different event than requested | The signer's key, kind, `created_at`, content and tags must match the request. nostr-tools has checked the signature | `checkSignedEvent` in `src/services/signer/verify.ts`, called by `RemoteSigner.signEvent` | Any change to the event | None found | `tests/signers.test.ts`: "rejects an event signed by another key", "rejects an event the signer changed", "rejects an event the signer re-dated" |
| A signer hands a draft back unencrypted | An empty result, or one equal to the plain text, is refused and nothing is sent | `RemoteSigner.nip44EncryptToSelf` in `src/services/signer/RemoteSigner.ts` | A signer that returns an empty result or the plain text | A signer that returns other text, such as modified plain text, which is sent in the signed wrap; a signer that encrypts to the wrong key, which the signer is trusted not to do | `tests/signers.test.ts`: "refuses a signer that hands the draft back unencrypted or empty" |
| A signer's error is mistaken for a different failure | Exact refusal prefixes mark an ended connection. nostr-tools' closed-subscription and timeout messages mark a missed answer, which never marks the connection ended. Anything else passes through | `isConnectionEndedRefusal`, `isReplyMissed`, `SignerConnectionEndedError` and `SignerReplyMissedError` in `src/services/signer/errors.ts`; `RemoteSigner.request` | Mislabelled failures | Refusal wording from signers other than Bancwr, which is reported as a plain failure | `tests/signerErrors.test.ts`: "recognises Bancwr's refusals for an ended connection", "recognises nostr-tools reporting an answer that never arrived", "reports a missed answer as that, without marking the connection ended" |
| Someone else answers a connection code | The `nostrconnect://` code carries a random secret that the answer must return. The code is valid for five minutes | `SignerManager.startNostrConnect` and `NOSTRCONNECT_WAIT_MS` in `session.ts`; the secret is checked by nostr-tools `BunkerSigner.fromURI` | Unsolicited connections | A code copied by someone watching the screen within five minutes | nostr-tools `BunkerSigner.fromURI`; no test in this repository |
| A relay or attacker substitutes the writer's relay list | The newest kind 10002 list signed by the writer's key is used. Other authors' lists and other kinds are ignored | `latestRelayList`, `lookupResult` and `selectWriteRelays` in `src/services/relayList.ts` | Forged lists and other authors' lists | A relay withholding the newest list | `tests/relayList.test.ts`: "ignores a list written by someone else", "picks the newest list", "does not take another author's list as an answer" |
| A draft is sent to public relays by mistake | Drafts go only to the writer's kind 10013 private relays when they have such a list. A list that cannot be read stops the save. "No list" needs every write relay to have answered | `NostrService.fetchPrivateRelays` in `src/services/NostrService.ts`; the draft save in `src/modals/Publish/index.ts`; `parsePrivateRelays` in `src/services/drafts.ts` | A failed lookup, silent write relays, a list that does not decrypt | A private list the writer has not published | `tests/draftService.test.ts`: "reports unreadable, not none, when the signer refuses to decrypt the list", "needs every write relay to answer before it reports no list"; `tests/drafts.test.ts`: "throws when the content cannot be read, so it is never taken for an empty list" |
| A relay tricks the plugin into signing a login for another relay | A NIP-42 login is signed only while saving a draft, only for a relay the draft is going to, and only in its exact shape | `isRelayLogin` in `drafts.ts`, used by `NostrService.send` | Other relays, other kinds, extra tags, logins while publishing an article | None found | `tests/drafts.test.ts`: "refuses a login for a relay we are not sending to", "refuses anything that is not exactly a login"; `tests/draftService.test.ts`: "refuses a login for any other relay, and anything that is not a login", "is not offered when publishing an article" |
| Another identity takes over a note's article or draft | A note records the identity that published or drafted it. Publishing it as another identity starts a new article, and a draft is removed only by the identity that saved it | `planPublish` in `src/services/publishedState.ts`; `clearSavedDraft` in `src/modals/Publish/index.ts` | Editing, replacing or removing another identity's article or draft from a shared or synced note | A note from before the author was recorded, which is treated as the connected identity's own. A note whose only Nostrlish property is a hand-set `nostr-d` is a new article under the connected identity | `tests/publishedState.test.ts`: "does not let another identity take over a draft: it starts an article of its own", "plans a new article when the note was published by another identity" |
| A new article silently replaces one of the writer's own | Before the first publish or draft save of a new article, the write relays are asked for a kind 30023 from the writer with the chosen identifier. If one is found, or no relay answers, the writer is warned and must select the button again. The identifier is fixed once a note is published or drafted | `NostrService.findArticle` in `src/services/NostrService.ts`; `addressIsFree` and the locked Identifier field in `src/modals/Publish/index.ts`; `planPublish` in `publishedState.ts` | Reusing an identifier by mistake, such as two notes with the same file name, or a `nostr-d` set by hand | An article only on relays that are not in the writer's relay list; a writer who confirms the warning | `tests/draftService.test.ts`: "finds the writer's article with the identifier on the write relays", "ignores articles at another address, whatever the relay sends", "says no relay answered when none could be reached". The dialog's warning is checked by hand |
| A draft is readable by the relay | The unsigned article is NIP-44 encrypted to the writer's own key inside a kind 31234 wrap. No kind 30023 is published | `NostrService.saveDraft`; `buildDraftEvent` and `buildDraftWrap` in `drafts.ts` | Text, title, summary, tags and the `client` tag | The identifier, timing and images, which the README documents | `tests/drafts.test.ts`: "does not show the article's text, title or summary to anyone else", "cannot be decrypted with another key"; `tests/draftService.test.ts`: "publishes one kind 31234 wrap, to the given relays only, and no kind 30023" |
| A Blossom authorisation is intercepted and replayed | The server address must be `https`, or `http` to this computer only, with no username or password. The authorisation names one blob's hash and expires after five minutes | `blossomUrlProblem` in `src/services/blossom.ts`; `buildBlossomUploadAuth` and `BLOSSOM_AUTH_TTL_SECONDS` in `src/services/signer/events.ts` | Other blobs, later use, plain `http` to another host | The authorisation has no nonce and names no server, so a copied one can be presented again, to any server, for the same blob until it expires, unless the server refuses it. It can only upload that same public image | `tests/blossom.test.ts`: "refuses plain http to another computer", "refuses an address with a username or password"; `tests/events.test.ts`: "authorises one upload of one blob, for a few minutes (BUD-11)", "rejects anything but a SHA-256 hex digest" |
| Unreviewed code reaches `master` | Ruleset 28943204: pull request, the `build` check (up to date with `master`), code-owner review, resolved threads, squash merges and linear history. Release PRs get their `build` check from `release.yml` | Ruleset 28943204; `.github/CODEOWNERS`; the "Run the build check on the release PR" step in `.github/workflows/release.yml` | Everyone except repository admins | The admin bypass, set to "always" (see accepted risks) | Ruleset settings, checked at each security review |
| The release publishes something other than the tagged commit | Built from the release commit; `package.json` and `manifest.json` versions must match the tag; the release stays a draft until its files are attached; actions are pinned to commit SHAs; tokens have least privilege; each file has a build provenance attestation | `.github/workflows/release.yml` | Version mismatch, partial releases, moved action tags, swapped files | A compromise of the workflow itself | At each security review: the release files' digests match a local build of the tag, and `gh attestation verify` passes for each |
| A vulnerable dependency ships | Dependabot opens weekly pull requests for npm packages and workflow actions; `npm audit` at each review | `.github/dependabot.yml` | Known advisories | Unknown ones | `npm audit` at each security review |

### Changes from the 0.3.0 walk

These rows were updated against `master` after 0.3.0:

- **A signer's error is mistaken for a different failure** also covers `SignerReplyMissedError` (#67). An answer
  that never arrived is reported as that, and never marks the connection ended.
- **The session key leaks through sync** now includes iOS and Android (#66, #67). SecretStorage there is to confirm:
  this row says so until the device tests on #66 are recorded.
- **Unreviewed code reaches `master`**: release PRs now get a `build` check, which `release.yml` starts on the
  release branch (#70). The admin bypass is still set to "always".
- **A signer hands a draft back unencrypted** is a row of its own. The 0.2.0 review listed it; the 0.3.0 walk
  folded it into the draft rows.
- **A compromised plugin signs or decrypts more than it should** now records that the NIP-44 permissions are not
  limited to the writer's own key. The risk is accepted (#72).
- **Another identity takes over a note's article or draft** is new. The control was in 0.3.0 but not in its walk.
  Since threenine/workspace#172, a note with only a hand-set `nostr-d` is a new article, not an update.
- **A new article silently replaces one of the writer's own** is new, with the chosen identifier
  (threenine/workspace#172).
- The 0.3.0 Verdict column is not kept here. Verdicts belong to each review.

## Accepted risks

| Risk | Why it is accepted | Decided |
| --- | --- | --- |
| **L3:** a signer approval link (`auth_url`) may be `http`, and signer and publishing relays may be `ws://` | Signer traffic and drafts are encrypted either way, and relays are the writer's own choice. `openAuthUrl` in `SignerManager.ts` opens only `http` and `https` links | 13 December 2026 |
| The address a Blossom server returns for an upload is put into the article as given | The writer chose the server, and the image is public either way | 13 December 2026 |
| **I1:** every published article carries a public `client` tag naming Nostrlish (NIP-89) | Public metadata, common across Nostr clients. The README's "Security and privacy" section says so (#65) | 15 December 2026 |
| **D2:** two `minimatch` advisories reached through `eslint-plugin-obsidianmd` | Lint tools only, not bundled into `main.js`. Dependabot picks up a fixed version when one is released | 15 December 2026 |
| **A1:** repository admins can bypass the `master` ruleset, set to "always" | The repository has one code owner, who cannot approve their own pull requests. Each change still passes `build` in its pull request, and releases are checked at each review | 13 December 2026 |
| The NIP-44 signer permissions (`nip44_encrypt`, `nip44_decrypt`) are granted for any key, not only the writer's own | Both are needed, for drafts and the private relay list. NIP-46 has no way to ask for less, and no signer checked (nsec.app, Amber, Primal, Bancwr) can limit a grant to one key. Nostrlish uses them only with the writer's own key, and the README tells writers to have their signer ask each time, or in Amber to allow only the content types Nostrlish uses (#72) | 15 December 2026 |

## Out of scope

- nostr-tools, beyond the checks this repository makes on what it returns.
- Obsidian and its SecretStorage.
- Relays, Blossom servers and remote signers.
- The writer's device and operating system.

## Keeping it current

- A pull request that adds, moves or weakens a control updates its row here in the same pull request.
- A new accepted risk is added with the decision and its date.
- Each security review re-checks every row against the version it reviews, updates "Last reviewed" at the top, and
  records its own verdicts in the review.
- Anything still under investigation stays out of this file until it is fixed or accepted.
