# Nostrlish

Nostrlish is an [Obsidian](https://obsidian.md) plugin that publishes your notes to Nostr as long-form articles
([NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md), kind `30023`). You write in Markdown in your own
vault, then publish to the relays you already use, without leaving Obsidian.

It is for writers who keep their work in Obsidian and want it on Nostr under their own identity.

Nostrlish was called Obstrlish before version 0.2.2. Only the name changed. The plugin id and its folder in your vault
are still `obstrlish`, and your settings and signer connection carry over when you upgrade. The repository moved from
`threenine/obstrlish` to `threenine/nostrlish` after 0.5.0; links to the old name still work.

- **Your private key stays in your signer.** Nostrlish signs through a NIP-46 remote signer and never sees the key.
- **Your relays, not ours.** Articles go to the write relays in your own Nostr relay list.
- **Edit after publishing.** Publishing a note again updates the same article.
- **Private drafts.** Save an article to Nostr encrypted to your own key before it is public.
- **Images included.** Images in the note and the feature image are uploaded to your Blossom server.

## Requirements

- Obsidian 1.13.0 or later, on desktop, iOS or Android. On Obsidian 1.11 or 1.12, Obsidian installs Nostrlish 0.2.5, the last version that supports them.
- A NIP-46 remote signer, such as [Bancwr](https://diogel.io/bancwr), Symudol, Amber or nsec.app. A signer is an app that holds your private key
  and signs on your behalf.
- A Nostr relay list ([NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md)) with at least one write
  relay. Most Nostr clients set this up for you.
- A [Blossom](https://github.com/hzrd149/blossom) server to hold your images.

## Install

### From Obsidian

1. In Obsidian, open **Settings → Community plugins** and make sure **Restricted mode** is off.
2. Select **Browse**, search for **Nostrlish**, and select **Install**.
3. Select **Enable**.

You can also open the [Nostrlish listing](https://community.obsidian.md/plugins/obstrlish) in your browser and select
**Add to Obsidian**.

New versions then appear under **Settings → Community plugins → Check for updates**. The two ways below install a
release by hand, or through BRAT.

### From a release

1. Download `main.js`, `manifest.json` and `styles.css` from the
   [latest release](https://github.com/threenine/nostrlish/releases/latest).
2. Create the folder `<your vault>/.obsidian/plugins/obstrlish/` and copy the three files into it.
3. In Obsidian, open **Settings → Community plugins**, make sure **Restricted mode** is off, and enable **Nostrlish**.

### With BRAT

1. Install and enable the [BRAT](https://github.com/TfTHacker/obsidian42-brat) community plugin.
2. In BRAT's settings, select **Add Beta plugin** and enter `threenine/nostrlish`.
3. Enable **Nostrlish** in **Settings → Community plugins**.

## Set up

Open **Settings → Nostrlish**. There are three things to set: your signer, your image server, and a check of your
relays.

### Connect a remote signer

![The Nostrlish settings with no signer connected: Connect with a bunker URI, Connect with a code, Signer relays and Blossom Server URL](images/settings-signer-disconnected.png)

Under **Remote signer**, connect in one of two ways:

- **Connect with a bunker URI.** Copy the `bunker://` URI your signer gives you, or a NIP-05 address that names one.
  Paste it in and select **Connect**. Approve the connection in your signer if it asks.
- **Connect with a code.** Select **Show code**, then scan the QR code with a mobile signer, or select **Copy code**
  and paste the `nostrconnect://` code into your signer. The code is valid for five minutes.

![The connection code dialog, listing what Nostrlish asks the signer for, with the QR code and connection code blurred](images/connect-with-code.png)

#### On a phone or tablet

On iOS and Android the connection code dialog also has **Open in signer app**, which hands the code to a signer app
on the same device, such as Amber on Android. Approve the connection there, then return to Obsidian. Without a signer
app on the device, use **Copy code** or a `bunker://` URI from a signer such as a Bancwr bunker or nsec.app.

Each publish asks your signer to approve, so on a phone you switch to the signer app and back. While Obsidian is in
the background, your phone may close its connection to the signer, and the signer's answer can be lost. Nostrlish
then tells you "Your signer's answer did not reach Nostrlish". Nothing was published: select **Publish** again.

**Signer relays** are the relays named in the connection code, as a comma-separated list of `wss://` addresses. The
default is `wss://relay.nsec.app`. Your signer must be able to reach them. They are used to talk to your signer, not
to publish.

Once connected, the settings show **Connected** with the public key (`npub`) you are publishing as, and a
**Disconnect** button. You can also end the connection from your signer.

![The Nostrlish settings with a signer connected: the public key in use, the Blossom server address and the three publishing relays](images/settings-signer-connected.png)

Each device connects separately. If you sync your vault to another device, its settings show
**Not connected on this device** until you connect there too.

If your signer has revoked, replaced or expired the connection, it refuses to sign, and Nostrlish
tells you "Your signer has ended Nostrlish's connection". The settings then show **Connection ended**
instead of **Connected**. Select **Disconnect**, then connect again with a new bunker URI or code.

#### What Nostrlish asks your signer for

| Permission | Used for |
|------------|----------|
| `sign_event:30023` | Publishing articles |
| `sign_event:24242` | Uploading images to Blossom |
| `sign_event:31234` | Saving a private draft |
| `nip44_encrypt` | Encrypting a draft to your own key, so only you can read it |
| `nip44_decrypt` | Reading your private relay list, which is encrypted to your own key |
| `sign_event:22242` | Logging in to a private relay that asks before it takes a draft |

It does not ask to sign notes, messages, reactions, profile changes or relay lists.

`nip44_encrypt` and `nip44_decrypt` are broader than Nostrlish's use of them. Signers grant them for any key, so an
app holding them could encrypt to, or decrypt from, anyone, including your private messages. Nostrlish uses them
only with your own key, and only when you save a draft or it reads your private relay list. To limit them:

- **Ask every time.** If your signer can ask for each request instead of always allowing these two, choose that, and
  you see each use. nsec.app, Amber and Primal can.
- **Or, in Amber, allow only what Nostrlish uses.** Instead of asking every time, remember a choice for one type of
  content: encrypting an **event** (the draft) and decrypting a **tag array** (the private relay list). Those then
  go ahead without a prompt, and Amber still asks about anything else, such as a message.

If the settings show **Reconnect to save drafts**, the connection was made before drafts existed and the signer was
not asked for the draft permissions. Select **Disconnect**, then connect again. Publishing works without doing so.

### Set your Blossom server

Enter the address of your Blossom server in **Blossom Server URL**, for example `https://blossom.example.com`.
Nostrlish uploads images there and puts their addresses in the article. Publishing needs it, because every article
has a feature image.

The address must start with `https://`, because each upload carries a signed authorisation. Plain `http://` is
accepted only for a server on the same computer, such as `http://localhost:3000`. The address is checked and saved
when you leave the field.

### Choose how articles are identified

Every article has an identifier, its `d` tag, which is the last part of its Nostr address. Sites that show your
articles often use it as the URL slug. **Article identifier** chooses what a new article starts with:

- **Random** (the default): eight random characters, such as `a3f9c2e1`.
- **From file name**: the note's file name in lowercase, with hyphens between words. `Web of Trust.md` becomes
  `web-of-trust`. Accents are removed and other characters become hyphens. If nothing usable is left, such as for
  a file name of only digits, the identifier is random.

You can change the identifier in the publish dialog before the article is first published or saved as a draft.

### Check your publishing relays

There is nothing to configure here. With a signer connected, **Publishing relays** lists the relays your articles
will go to: the write relays in your Nostr relay list, which are the relays marked for writing or for both reading
and writing. Relays marked read-only receive nothing. Select the refresh button to look the list up again.

- **To change where you publish,** edit your relay list in a Nostr client. Nostrlish looks the list up each time you
  open the publish dialog, so a change takes effect on your next publish.
- **If you have no relay list,** or it names no write relays, the settings show **No publishing relays** and
  Nostrlish does not publish. Set your relays in a Nostr client first.
- **To find your list,** Nostrlish asks your signer relays and four public relays (`purplepag.es`, `relay.damus.io`,
  `relay.primal.net` and `nos.lol`). It uses them only for the lookup. It publishes to one of them only if your own
  list names it.

## Write a new article

Open the command palette and run **Nostrlish: New Nostr article**. Nostrlish creates a note called `Untitled article`
and opens it. The note goes where Obsidian puts new notes (**Settings → Files and links → Default location for new
notes**). If the name is taken, a number is added. An existing note is never overwritten.

![The command palette showing the Nostrlish: New Nostr article command](images/command-new-article.png)

The command needs no signer and no other plugin. The new note starts with the properties Nostrlish reads when you
publish, and one placeholder line:

```markdown
---
title:
summary:
tags: []
---

Write your article here.
```

| Property | Used for | If you leave it empty |
|----------|----------|-----------------------|
| `title` | The article's title | The note's file name is used |
| `summary` | The short description shown with the article in Nostr clients | The article has no summary |
| `tags` | The article's topics, as a list | The article has no tags |

Replace the placeholder line with your article. Nostrlish publishes the note's text as it is written.

You do not have to start from the command. Any Markdown note works, with or without these properties.

## Publish an article

Open the note and select the newspaper icon, **Publish to Nostr**, in Obsidian's ribbon. If no signer is connected,
Nostrlish says so and opens its settings.

Nostrlish first looks up your relay list. If it finds no write relays, or cannot reach a relay to ask, it stops
there. Nothing is uploaded, signed or sent.

![The publish dialog for a new article, with title, summary, feature image, tags, publishing relays and the Cancel, Save as draft and Publish buttons](images/publish-dialog.png)

The publish dialog shows:

| Field | What it is |
|-------|------------|
| Status line | Whether this is a new article, an update of a published one, or a saved draft |
| **Identifier** | The article's `d` identifier. For a new article it starts as the **Article identifier** setting chooses, and you can change it: use lowercase letters, digits and hyphens, and not only digits. It is fixed once the article is published or saved as a draft, because changing it would make a different article |
| **Title** | Taken from the note's `title` property, or its file name |
| **Summary** | Taken from the `summary` property |
| **Feature Image** | The banner shown with the article. Select the upload button to choose an image; 1024×470 suits most clients. An article cannot be published without one |
| **Tags** | Taken from the `tags` property. Type a tag and press Enter to add one; select the `x` on a tag to remove it |
| **Publishing to** | The relays the article will go to, with a refresh button |

Select **Publish**. Nostrlish then:

1. Uploads the images embedded in the note (`![[image.png]]`) to your Blossom server and points the article at the
   uploaded copies. PNG, JPEG, GIF, BMP and SVG files are uploaded.
2. Asks your signer to sign the article.
3. Sends it to your relays and tells you which accepted it and which did not.

Your signer is asked to approve each signature: one for the feature image when you choose it, one for each embedded
image, and one for the article. If the signer refuses, or does not answer within a minute, nothing is published.
If its answer did not arrive, Nostrlish says so, and you can select **Publish** again.

Before a new article is first published or saved as a draft, Nostrlish asks your write relays whether you already
have an article with that identifier. If you do, publishing replaces it, so Nostrlish warns you: change the
identifier, or select the button again to go ahead. It also warns you if none of your relays answered.

One relay accepting the article counts as published. If none accepts it, Nostrlish says so and the note is not
changed, so you can try again.

## Save a private draft

In the publish dialog, select **Save as draft** to save the article to Nostr without making it public. Nostrlish
follows [NIP-37](https://github.com/nostr-protocol/nips/blob/master/37.md): your signer encrypts the article to your
own key, and Nostrlish publishes the result as a draft that only you can read. No article is published.

- **Where drafts go.** If you keep a private relay list (kind `10013`), drafts go to those relays and nowhere else.
  If you have none, they go to your write relays. The text is encrypted either way.
- **Saving again** replaces the earlier draft. It does not add a second one.
- **Publishing** a drafted note publishes the article under the same identifier and removes the draft from the relays
  that took it. If any of them does not confirm, Nostrlish tells you which, keeps the draft recorded in the note, and
  tries again the next time you publish the note.
- **Drafts expire** after 90 days, as NIP-37 recommends. Save the draft again to keep it longer.
- **You can draft changes to a published article.** The published article stays as it is until you publish the
  update.
- **A feature image is not needed** to save a draft.
- **Only the identity that saved a draft can replace or remove it.** If you connect a different identity, saving or
  publishing the note starts a new article of its own, and the earlier draft is left to expire.
- **If Nostrlish cannot check all of your write relays** for a private relay list, it does not save the draft. It
  sends a draft to your write relays only when it is sure you have no private list.

Your signer is asked to approve the encryption and the draft's signature. With a private relay list it is also asked
to decrypt that list, once per Obsidian session, and to sign a login if the relay asks for one. If the signer
refuses, nothing is saved and the note is not changed.

## Update a published article

After an article is published, Nostrlish records it in the note's properties. The next time you publish that note,
the dialog opens as an update: it says when the article was published and last updated, and the button reads
**Publish update**. Publishing then replaces the article. It does not create a second one.

![The publish dialog for a published article, headed Publish update, showing when it was published and last updated and the stored feature image](images/publish-dialog-update.png)

An update keeps the article's identifier and its original publication date, as
[NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md#editability) describes. The title, summary, tags
and feature image are pre-filled from the note, so you do not have to upload the image again. Upload another image
only if you want to replace it.

- **The identifier never changes.** An update always uses the identifier the article was first published with.
- **To publish a note as a new article again,** delete its `nostr-d` property. The earlier article stays on Nostr.
- **If you connect a different Nostr identity,** you cannot edit an article the earlier one published. Nostrlish
  tells you, and publishes a new article under the connected identity.

## Properties Nostrlish writes to a note

Nostrlish keeps track of a note's article in the note's own properties, so the record travels with the note. It
writes them after a relay accepts a publish or a draft. If no relay accepts, it writes nothing.

| Property | Holds |
|----------|-------|
| `nostr-status` | `draft` until the article is published, then `published` |
| `nostr-d` | The article's identifier. The draft and the published article share it, and it is what makes the next publish an update |
| `nostr-event-id` | The id of the latest published version |
| `nostr-naddr` | The article's Nostr address (`naddr`), which you can paste into a Nostr client to open it |
| `nostr-published-at` | When the article was first published, in UTC |
| `nostr-updated-at` | When it was last published, in UTC |
| `nostr-image` | The published feature image's address |
| `nostr-draft-event-id` | The id of the latest saved draft |
| `nostr-draft-saved-at` | When the draft was last saved, in UTC |
| `nostr-draft-naddr` | The draft's Nostr address: who saved it and which relays hold it |
| `nostr-draft-image` | The feature image saved with the draft; empty when the draft has none |

It also saves the title, summary and tags you published or drafted with to `title`, `summary` and `tags`. Your other
properties and the note's text are not changed.

Do not edit the `nostr-` properties by hand, apart from two cases:

- **Delete `nostr-d`** to start a new article.
- **Set `nostr-d`** on a note that has never been published or saved as a draft to choose its identifier. Nostrlish
  publishes it as a new article under that identifier, with its own publication date. A note that has any other
  `nostr-` property is treated as published, so this works only before the first publish.

## Security and privacy

- **Your private key never reaches Obsidian.** It stays in your remote signer, which approves each signature.
- **Nostrlish keeps one session key** for the signer connection, in Obsidian's secret storage on the device. It is
  not in the plugin's `data.json` and is not synced with your vault.
- **The plugin's `data.json` holds nothing secret:** your public key, the signer's address, your signer relays and
  your Blossom server address.
- **A signer decides what it approves.** Nostrlish asks only for the permissions listed above, but check what your
  signer shows before you approve a connection.
- **Published articles are public and permanent in practice.** Relays may keep copies of earlier versions after an
  update.
- **Published articles name Nostrlish.** Each article carries a public `client` tag
  ([NIP-89](https://github.com/nostr-protocol/nips/blob/master/89.md)) with the value `nostrlish`, so anyone can see
  it was published with Nostrlish. A private draft has the tag only inside its encryption.
- **A private draft hides the text, title, summary and tags.** It does not hide that you saved a draft, when, or the
  article's identifier, which the relay can see.
- **Images are always public.** The feature image and embedded images are uploaded to your Blossom server when you
  publish or save a draft, including for a private draft.

The [threat model](docs/threat-model.md) lists the threats Nostrlish guards against, the control for each, and
the risks that are accepted. Each security review re-checks it.

## Upgrading from 0.1.x

Versions before 0.2.0 asked for your private key (`nsec`) and stored it unencrypted in the vault's `data.json`.
Nostrlish no longer accepts a pasted key. When you upgrade, it deletes the saved key from `data.json`, tells you
once, and asks you to connect a remote signer before you publish.

- **Rotate the key if it may have been copied.** Deleting it from `data.json` does not remove it from sync history,
  backups or Git. If your vault was synced, backed up or committed while it held your `nsec`, consider that key
  exposed and move to a new one.
- **Update Nostrlish on every device.** An older version on another device can write the key back into a synced
  `data.json`. Nostrlish removes it again the next time it loads, but only once every device is updated does it
  stay gone.
- **Your relays now come from your Nostr relay list.** Earlier versions kept their own list of publishing relays.
  Nostrlish removes that list from `data.json` when you upgrade. A relay that was only in the old plugin list is no
  longer published to: add it to your relay list in a Nostr client if you still want it.
- **Earlier articles are not linked to their notes.** A note published with a version before 0.2.0 has no `nostr-d`
  property, so its next publish creates a new article.

## Feedback and contributing

Found a problem, or have a suggestion? [Open an issue](https://github.com/threenine/nostrlish/issues).

Pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project, test a change and
open a pull request.

## Licence

Nostrlish is released under the [MIT licence](LICENSE).
