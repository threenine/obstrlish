# Changelog

## [0.2.0](https://github.com/threenine/obstrlish/compare/0.1.4...0.2.0) (2026-12-11)


### ⚠ BREAKING CHANGES

* Obstrlish no longer accepts a pasted private key (nsec). Upgrading deletes the key that versions before 0.2.0 stored unencrypted in data.json; connect a remote signer to publish. If your vault was synced, backed up or committed to Git while it held the key, consider the key exposed and rotate it. Update Obstrlish on every device that shares the vault, or an older version can write the key back.

### Features

* remove pasted nsec signing ([9984e24](https://github.com/threenine/obstrlish/commit/9984e247100208ccd2e8756ba6d64592df8fe0ef))
* sign in and sign events with a NIP-46 remote signer ([9a2c64e](https://github.com/threenine/obstrlish/commit/9a2c64e047a59ecd0f5dda52a220d8ee7c539ae7))
* sign in and sign events with a NIP-46 remote signer ([90d9d54](https://github.com/threenine/obstrlish/commit/90d9d547c7d611f23b9fd443cdafae948ffe8492))
