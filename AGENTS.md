# Agent Assistant: Nostrlish Plugin

This file provides context and instructions for AI agents working on the Nostrlish Obsidian plugin.

## Project Overview
Nostrlish is an Obsidian plugin for publishing markdown notes to the Nostr protocol (specifically long-form Kind 30023). It handles:
- Signing through a NIP-46 remote signer (`src/services/signer/`). The user's key never reaches the plugin; only a session key, kept in Obsidian's `SecretStorage`. There is no local-key signing: a pasted `nsec` from versions before 0.2.0 is deleted from `data.json` on load (`src/migration.ts`).
- Publishing only to the write relays in the writer's NIP-65 relay list (kind `10002`), looked up when the publish dialog opens (`src/services/relayList.ts`, `src/services/NostrService.ts`). The plugin keeps no publishing relay list of its own: `relayConfigurationEnabled` and `relayURLs` from versions before 0.2.0 are deleted from `data.json` on load (`src/migration.ts`). The discovery relays are used only to find the list, never as a publishing fallback.
- Image uploads to blossom servers.
- Publishing, bookmarking, and highlighting on Nostr.

## Core Stack
- **Language**: TypeScript
- **Framework**: Obsidian Plugin API
- **Nostr Library**: `nostr-tools`
- **Build Tool**: `esbuild`

## Key Directories & Files
- `main.ts`: Entry point for the plugin, lifecycle management, and UI registration.
- `src/services/`: Core logic (Nostr, Image uploads). `src/services/signer/`: signers, session handling and event builders.
- `src/commands/`: Command palette commands. `newArticle.ts` backs **New Nostr article**, which creates a note from the built-in template in `src/services/articleTemplate.ts`. The template holds the frontmatter `ArticleExtractor` reads (`title`, `summary`, `tags`).
- `src/services/publishedState.ts`: what a note records about its published article, in `nostr-` frontmatter properties. `planPublish` decides whether a publish is a new article or an edit; an edit reuses the `d` identifier and the original `published_at` (`buildArticleEvent` in `src/services/signer/events.ts`). The publish dialog writes the state with `processFrontMatter` only after a relay accepted the article. A new article's `d` identifier comes from the **Article identifier** setting (random, or `slugifyIdentifier` of the file name), or from a `nostr-d` set by hand on a note with no other Nostrlish property (`preset`); the dialog lets the writer edit it until the first publish or draft save, checks it with `identifierProblem`, and asks the write relays for an existing article at that address first (`NostrService.findArticle`). Never let an update change `d`.
- `src/services/drafts.ts`: private drafts (NIP-37). **Save as draft** has the signer NIP-44 encrypt the unsigned article to the writer's own key and publishes it as a kind `31234` wrap; it never publishes a kind `30023`. Wraps go only to the writer's kind `10013` private relays when they have such a list; a list that cannot be read stops the save and is never treated as empty, and "no list" needs every write relay to have answered. The note records who saved a draft and which relays hold it (`nostr-draft-naddr`); a draft is cleared on those relays, by that identity, and stays recorded until every one confirms. A relay login (kind `22242`) is signed only for a relay the draft is going to. `REQUESTED_PERMS` in `src/services/signer/session.ts` is the full list of what the signer is asked for: do not widen it without the owner's decision.
- `docs/threat-model.md`: the threat model. Each row names a control, where it is enforced, and how it is verified: a test where there is one, otherwise what checks it. A change that adds, moves or weakens a control updates its row in the same pull request.
- `src/tabs/`: Settings interface.
- `src/modals/`: User interaction dialogs.
- `manifest.json`: Plugin metadata for Obsidian.
- `package.json`: Dependencies and build scripts.
- `.juine/guidelines.md`: In-depth project architecture and feature descriptions.

## Development Workflow
- **Install Dependencies**: `npm ci` (Node version in `.nvmrc`; `package-lock.json` is canonical).
- **Build**: `npm run build` or `npm run dev` (watch mode). CI runs `npm ci` and `npm run build` on every pull request.
- **Commits**: Use Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:` and so on). release-please reads them to choose the next version and write the changelog.
- **Releases**: release-please opens a `chore(release): <version>` pull request; merging it tags, builds and publishes the GitHub release. Never edit `CHANGELOG.md`, the versions in `package.json` or `manifest.json`, or `.release-please-manifest.json` by hand, and never push tags. See `RELEASING.md`.
- **Deployment**: The `main.js`, `manifest.json`, and `styles.css` files are required in the Obsidian vault's `.obsidian/plugins/obstrlish/` directory.

## Tips for Agents
- **Environment**: Always check `manifest.json` for the current version and API requirements.
- **Settings**: Plugin settings are persisted in `data.json` within the plugin folder (managed by Obsidian's `saveData` API).
- **Icons**: Uses Lucide icons (standard in Obsidian).
- **Error Handling**: Use Obsidian's `Notice` for user-facing feedback.
- **Testing**: `npm test` runs the Vitest unit tests in `tests/` (pure logic: event builders, signer session handling, signers with a fake bunker, relay-list selection, settings migrations, the article template, the published and draft state, edit events, draft wraps, draft saving against faked relays, and the new-article command against a fake vault). Anything that touches Obsidian or a real signer is verified by hand in a test vault.

## Contextual Knowledge
Refer to `.juine/guidelines.md` for a deeper dive into the `NostrService` and `ImageUploadService` implementations.
