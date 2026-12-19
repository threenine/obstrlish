# Changelog

## [0.5.0](https://github.com/threenine/obstrlish/compare/0.4.1...0.5.0) (2026-12-19)


### Features

* choose the article's d identifier ([#80](https://github.com/threenine/obstrlish/issues/80)) ([de6448b](https://github.com/threenine/obstrlish/commit/de6448b9f806d5153d9a564fa151e4260dfcd339))

## [0.4.1](https://github.com/threenine/obstrlish/compare/0.4.0...0.4.1) (2026-12-16)


### Bug Fixes

* make the feature image picker with createEl ([5daaaf0](https://github.com/threenine/obstrlish/commit/5daaaf0636c2b1abf3e02552c3f35cbc1bc523bd))

## [0.4.0](https://github.com/threenine/obstrlish/compare/0.3.0...0.4.0) (2026-12-15)


### Features

* support Obsidian on iOS and Android ([#67](https://github.com/threenine/obstrlish/issues/67)) ([f671006](https://github.com/threenine/obstrlish/commit/f671006acb859e193f2b45094acaa02f050991b5))

## [0.3.0](https://github.com/threenine/obstrlish/compare/0.2.5...0.3.0) (2026-12-15)


### Features

* make the settings searchable in Obsidian's settings search ([#49](https://github.com/threenine/obstrlish/issues/49)) ([f15347e](https://github.com/threenine/obstrlish/commit/f15347ea14877c2ac96819f509c1f472087e2467))
* name Nostrlish in a client tag on published articles ([#59](https://github.com/threenine/obstrlish/issues/59)) ([4915a05](https://github.com/threenine/obstrlish/commit/4915a05604f6a9b5f29c506e70329a2b80fccd4e))


### Bug Fixes

* keep the original error as the cause when rethrowing ([#60](https://github.com/threenine/obstrlish/issues/60)) ([555f7ed](https://github.com/threenine/obstrlish/commit/555f7ed88bd6584ff638be508ab494d3ad2b5e10))
* say when the remote signer has ended the connection ([#57](https://github.com/threenine/obstrlish/issues/57)) ([764268f](https://github.com/threenine/obstrlish/commit/764268f12a5b9187a46968b4b050d58da850f855))
* show the bunker URI and signer relays help once ([#55](https://github.com/threenine/obstrlish/issues/55)) ([8cbc589](https://github.com/threenine/obstrlish/commit/8cbc5893631c683f36c5a5f16e3528297c0c75f8))

## [0.2.5](https://github.com/threenine/obstrlish/compare/0.2.4...0.2.5) (2026-12-14)


### Bug Fixes

* refuse signed events whose created_at differs from the request ([#47](https://github.com/threenine/obstrlish/issues/47)) ([31387ff](https://github.com/threenine/obstrlish/commit/31387ffb134f3f2c4a4f65e8857770fe96d32a73))

## [0.2.4](https://github.com/threenine/obstrlish/compare/0.2.3...0.2.4) (2026-12-14)


### Bug Fixes

* attest release files and stop attaching the zip ([#43](https://github.com/threenine/obstrlish/issues/43)) ([91a85a6](https://github.com/threenine/obstrlish/commit/91a85a682083f3ff90c9dc2369468c53c2412e41))

## [0.2.3](https://github.com/threenine/obstrlish/compare/0.2.2...0.2.3) (2026-12-14)


### Bug Fixes

* clear the community directory review's code warnings ([#41](https://github.com/threenine/obstrlish/issues/41)) ([6653eb2](https://github.com/threenine/obstrlish/commit/6653eb2200e3a257467354bc1a35651ae7b49706))

## [0.2.2](https://github.com/threenine/obstrlish/compare/0.2.1...0.2.2) (2026-12-14)


### Bug Fixes

* rename the plugin to Nostrlish ([#35](https://github.com/threenine/obstrlish/issues/35)) ([21132dc](https://github.com/threenine/obstrlish/commit/21132dc048231234a1cda27fee48688fc2f11e9f))

## [0.2.1](https://github.com/threenine/obstrlish/compare/0.2.0...0.2.1) (2026-12-14)


### Bug Fixes

* meet Obsidian's guidelines for the community directory ([#32](https://github.com/threenine/obstrlish/issues/32)) ([5256f74](https://github.com/threenine/obstrlish/commit/5256f741c3938198526fc0c73f749afaa6693e88))

## [0.2.0](https://github.com/threenine/obstrlish/compare/0.1.4...0.2.0) (2026-12-13)


### ⚠ BREAKING CHANGES

* Obstrlish publishes only to the write relays in your Nostr relay list (NIP-65, kind 10002). The plugin's own relay list is removed from data.json when you upgrade, and a relay that was only in that list is no longer published to. If you have no relay list, set one in a Nostr client before you publish.
* Obstrlish no longer accepts a pasted private key (nsec). Upgrading deletes the key that versions before 0.2.0 stored unencrypted in data.json; connect a remote signer to publish. If your vault was synced, backed up or committed to Git while it held the key, consider the key exposed and rotate it. Update Obstrlish on every device that shares the vault, or an older version can write the key back.

### Features

* add a New Nostr article command ([#19](https://github.com/threenine/obstrlish/issues/19)) ([a4187ab](https://github.com/threenine/obstrlish/commit/a4187ab2d5f0c033ae9764f87533ed1d0ea74f4b))
* publish to the writer's Nostr relay list ([e7681a2](https://github.com/threenine/obstrlish/commit/e7681a28162476522100aaa95b9528e3f97f0249))
* remove pasted nsec signing ([9984e24](https://github.com/threenine/obstrlish/commit/9984e247100208ccd2e8756ba6d64592df8fe0ef))
* save articles as private NIP-37 drafts ([#22](https://github.com/threenine/obstrlish/issues/22)) ([b75371f](https://github.com/threenine/obstrlish/commit/b75371fb606a14162c8632872159bb65525a4300))
* sign in and sign events with a NIP-46 remote signer ([9a2c64e](https://github.com/threenine/obstrlish/commit/9a2c64e047a59ecd0f5dda52a220d8ee7c539ae7))
* sign in and sign events with a NIP-46 remote signer ([90d9d54](https://github.com/threenine/obstrlish/commit/90d9d547c7d611f23b9fd443cdafae948ffe8492))
* track published articles and republish edits ([#21](https://github.com/threenine/obstrlish/issues/21)) ([9499a8e](https://github.com/threenine/obstrlish/commit/9499a8e9caa55f9ef7c33409c38307ba7468023e))


### Bug Fixes

* keep relay lookups and publication from interfering ([2ef75cd](https://github.com/threenine/obstrlish/commit/2ef75cda6716048c3d5a4d6e43742ef15f1ea079))
* list every requested permission in the connection code dialog ([#24](https://github.com/threenine/obstrlish/issues/24)) ([e5f5fce](https://github.com/threenine/obstrlish/commit/e5f5fce11c4cce5efd6251fdb4354ed4e251e836))
* refuse a plain http Blossom server URL ([#30](https://github.com/threenine/obstrlish/issues/30)) ([de09ea5](https://github.com/threenine/obstrlish/commit/de09ea5334693ebc5d82faaae87105c4bb494309))
* tidy the signer settings and link to Bancwr ([#26](https://github.com/threenine/obstrlish/issues/26)) ([0baeea3](https://github.com/threenine/obstrlish/commit/0baeea38e20de56af702be19ec0d45b236769c8c))
