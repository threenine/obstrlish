# Obstrlish

An Obsidian plugin that enables the publishing of long form articles (Kind 30023) to the Nostr Protocol. 

Nostr is an open protocol with a rapidly expanding suite of tools, simplifying the integration of Nostr across various 
corners of the Internet. 

1. **Native Markdown Support:** To begin, Obsidian employs plain text Markdown formatting for notes, just like all 
Nostr-based blogging platforms. This makes it an ideal choice for creating, formatting, and editing Nostr posts.

2. **Illustrative Preview:** While other blogging platforms offer preview tools, Obsidian has perfected this feature. 
It provides a beautifully customizable preview window that can be positioned anywhere in your workspace, allowing you 
to visualize how formatting, media, and embeds will appear in the published post

3. **State-of-the-Art Flexibility:** Since 2020, Obsidian has continuously improved the way writers interact with it. 
What sets it apart is not only the dedicated team but also its thriving community, all contributing to its refinement. 
Obsidian supports an extensive array of plugins, shortcuts, and hotkeys, offering unparalleled flexibility and 
customization. Comprehensive [documentation](https://help.obsidian.md/Home) and a ton of [videos](https://www.youtube.com/results?search_query=obsidian) 
and even [courses](https://youtu.be/WqKluXIra70?si=3ZlnOZA9o3xXys8M) on YouTube provide a wealth of information to 
tailor Obsidian to your preferences.

4. **Boosted Productivity:** The Nostr Writer plugin is a game-changer for power users of Obsidian. If you're already 
using Obsidian for note-taking, employing this tool to publish your notes on Nostr is a no-brainer. If you haven't 
explored it yet, I strongly recommend giving it a try. It has the potential to transform how you think, plan, and 
structure your ideas for the better. Trying it for broader objectives will help you appreciate how well it complements Nostr.

5. **Distraction-Free Composition:** While you may disagree, browsers can be a significant source of distraction, 
with constant alerts, notifications, and blinking extensions. Composing within Obsidian offers a tranquil, 
clutter-free experience, fostering focus and productivity.

## 🚀 Installation

Obstrlish is not yet listed in the Obsidian Community Plugins browser. Until it is, install it manually
from a GitHub release, or with the BRAT plugin.

### Manual install

- Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/threenine/obstrlish/releases/latest)
- Create the folder `<your vault>/.obsidian/plugins/obstrlish/` and copy the three files into it
- In Obsidian, go to `Settings` -> `Community plugins`, make sure `Restricted mode` is **off**, and enable `Obstrlish`

### BRAT

- Install and enable the [BRAT](https://github.com/TfTHacker/obsidian42-brat) community plugin
- In BRAT's settings, choose `Add Beta plugin` and enter `threenine/obstrlish`
- Enable `Obstrlish` in `Settings` -> `Community plugins`

## 🛠️ Usage

Once the plugin has been installed open your vault settings and navigate to the Obstrlish settings

![Settings Tab](images/Settings.png)

### Connect a remote signer

Obstrlish signs with a [NIP-46](https://github.com/nostr-protocol/nips/blob/master/46.md) remote signer, such as
Bancwr, Symudol, Amber or nsec.app. Your private key stays in the signer and never reaches Obsidian or your vault.
Obstrlish asks the signer only for what it uses:

| Permission | Used for |
|------------|----------|
| `sign_event:30023` | Publishing articles |
| `sign_event:24242` | Uploading images to Blossom |
| `sign_event:31234` | Saving a private draft |
| `nip44_encrypt` | Encrypting a draft to your own key, so only you can read it |
| `nip44_decrypt` | Reading your private relay list, which is encrypted to your own key |
| `sign_event:22242` | Logging in to a private relay that asks before it takes a draft |

It does not ask to sign notes, messages, reactions, profile changes or relay lists.

Under **Remote signer** in the Obstrlish settings, connect in one of two ways:

- **Bunker URI:** copy the `bunker://` URI your signer gives you (or a NIP-05 address that names one), paste it into
  **Connect with a bunker URI**, and select **Connect**. Approve the connection in your signer if it asks.
- **Connection code:** select **Show code** under **Connect with a code**, then scan the QR code with a mobile signer
  or paste the `nostrconnect://` code into your signer. The code names the relays in **Signer relays**
  (default `wss://relay.nsec.app`); your signer must be able to reach them.

When you publish, your signer is asked to approve each signature: one for the article and one for each image
uploaded to Blossom. If the signer refuses or does not answer within a minute, nothing is published.

Obstrlish keeps only a session key for the connection, in Obsidian's secret storage on this device. It is not in
`data.json` and is not synced. Each device connects separately: on a new device, connect again. To end the
connection, select **Disconnect**; you can also revoke it in your signer.

Obstrlish needs Obsidian 1.11.4 or later.

### Upgrading from 0.1.x

Versions before 0.2.0 asked for your private key (`nsec`) and stored it unencrypted in the vault's `data.json`.
Obstrlish no longer accepts a pasted key. When you upgrade, it deletes the saved key from `data.json`, tells you
once, and asks you to connect a remote signer before you publish.

- **Rotate the key if it may have been copied.** Deleting it from `data.json` does not remove it from sync history,
  backups or Git. If your vault was synced, backed up or committed while it held your `nsec`, consider that key
  exposed and move to a new one.
- **Update Obstrlish on every device.** An older version on another device can write the key back into a synced
  `data.json`. Obstrlish removes it again the next time it loads, but only once every device is updated does it
  stay gone.

Versions before 0.2.0 also kept their own list of publishing relays. Obstrlish now publishes only to the relays in
your Nostr relay list, and removes the old list from `data.json` when you upgrade. A relay that was only in the old
plugin list is no longer published to: add it to your relay list in a Nostr client if you still want it. See
[Publishing relays](#publishing-relays).

### Publishing relays
Obstrlish publishes to the relays in your Nostr relay list. This is the list you keep in your Nostr client
([NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md), kind `10002`). Your articles go to its write
relays: the relays marked for writing, or for both reading and writing. Relays marked read-only receive nothing.

There is nothing to configure in the plugin. With a remote signer connected, **Publishing relays** in the settings
lists the relays your articles will go to, and the publish dialog shows the same list before you publish. Select the
refresh button in either place to look the list up again.

- **To change where you publish,** edit your relay list in a Nostr client. Obstrlish looks the list up each time you
  open the publish dialog, so a change takes effect on your next publish.
- **If you have no relay list,** or it names no write relays, Obstrlish does not publish. It asks you to set your
  relays in a Nostr client first. Nothing is signed or sent.
- **To find your list,** Obstrlish asks your signer relays and a small set of public relays (`purplepag.es`,
  `relay.damus.io`, `relay.primal.net` and `nos.lol`). It uses them only for the lookup. It publishes to one of them
  only if your own list names it.

After you publish, Obstrlish tells you which relays accepted the article and which did not.



## 📝 Write a new article

Open the command palette and run **Obstrlish: New Nostr article**. Obstrlish creates a note called `Untitled article`
and opens it. The note is created where Obsidian puts new notes (**Settings → Files and links → Default location for
new notes**). If the name is taken, a number is added; an existing note is never overwritten.

The command needs no remote signer and no other plugin. The new note starts with the properties Obstrlish reads when
you publish, and one placeholder line:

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

Replace the placeholder line with your article: Obstrlish publishes the note's text as it is written. You can change
the title, summary and tags again in the publish dialog. The feature image is chosen there too, so it has no property.

Any note with these properties works the same way. You do not have to start from the command.

## 📰  Publish Articles

To publish articles you can simply click the Newspaper Icon that will appear in your Ribbon Tray on 
![Publish Articles](images/publish.png)

![Publish](images/publishing.png)

## 🔒 Save a private draft

In the publish dialog, select **Save as draft** to save the article to Nostr without making it public. Obstrlish
follows [NIP-37](https://github.com/nostr-protocol/nips/blob/master/37.md): your signer encrypts the article to your
own key, and Obstrlish publishes the result as a draft that only you can read. No article is published.

- **Where drafts go.** If you keep a private relay list (kind `10013`), drafts go to those relays and nowhere else.
  If you have none, they go to the write relays in your Nostr relay list. The text is encrypted either way.
- **Saving again** replaces the earlier draft. It does not add a second one.
- **Publishing** a drafted note publishes the article under the same identifier and removes the draft from the relays
  that took it. If any of them does not confirm, Obstrlish tells you which, keeps the draft recorded in the note, and
  tries again the next time you publish the note.
- **Only the identity that saved a draft can replace or remove it.** If you connect a different identity, saving or
  publishing the note starts a new article of its own, and the earlier draft is left to expire.
- **If Obstrlish cannot check all of your write relays** for a private relay list, it does not save the draft. It
  will not send a draft to your write relays unless it is sure you have no private list.
- **Drafts expire** after 90 days, as NIP-37 recommends. Save the draft again to keep it longer.
- **You can draft changes to a published article.** The published article stays as it is until you publish the update.
- **A feature image is not needed** to save a draft.

What a draft does not hide:

- **Images are public.** The feature image and any images in the note are uploaded to your Blossom server when you
  save a draft. Only the text, title, summary and tags are private.
- **The relay can see that you saved a draft,** when, and the article's identifier. It cannot read the article.

Obstrlish records the draft in the note's properties:

| Property | Holds |
|----------|-------|
| `nostr-status` | `draft` until the article is published, then `published` |
| `nostr-d` | The identifier the draft and the published article share |
| `nostr-draft-event-id` | The id of the latest saved draft |
| `nostr-draft-saved-at` | When the draft was last saved, in UTC |
| `nostr-draft-naddr` | The draft's Nostr address: who saved it and which relays hold it |
| `nostr-draft-image` | The feature image saved with the draft; empty when the draft has none |

Your signer is asked to approve the encryption and the draft's signature. With a private relay list it is also asked
to decrypt that list, once per Obsidian session, and to sign a login if the relay asks for one. If the signer
refuses, nothing is saved and the note is not changed.

**If you connected your signer before drafts were added,** it was not asked for these permissions. **Save as draft**
tells you to reconnect: select **Disconnect** under **Remote signer** in the settings, then connect again. Publishing
keeps working without reconnecting.

## 🔁 Update a published article

After an article is published, Obstrlish records it in the note's properties. The next time you publish that note,
the dialog opens as an update: it says when the article was published and last updated, and the button reads
**Publish update**. Publishing then replaces the article. It does not create a second one.

An update keeps the article's identifier and its original publication date, as
[NIP-23](https://github.com/nostr-protocol/nips/blob/master/23.md#editability) describes. The title, summary, tags
and feature image are pre-filled from the note, so you do not have to upload the image again. Upload another image
only if you want to replace it.

Obstrlish writes these properties after a successful publish:

| Property | Holds |
|----------|-------|
| `nostr-d` | The article's identifier. This is what makes the next publish an update |
| `nostr-event-id` | The id of the latest published version |
| `nostr-naddr` | The article's Nostr address (`naddr`), which you can paste into a Nostr client to open it |
| `nostr-published-at` | When the article was first published, in UTC |
| `nostr-updated-at` | When it was last published, in UTC |
| `nostr-image` | The feature image's URL |

It also saves the title, summary and tags you published with to `title`, `summary` and `tags`. Your other properties
and the note's text are not changed.

- **If no relay accepts the article,** nothing is written to the note.
- **To publish a note as a new article again,** delete its `nostr-d` property. The earlier article stays on Nostr.
- **A note published with a version before 0.2.0** has no `nostr-d`, so its next publish creates a new article.
- **If you connect a different Nostr identity,** you cannot edit an article the earlier one published. Obstrlish
  tells you, and publishes a new article under the connected identity.
- **Do not edit the `nostr-` properties by hand,** apart from deleting `nostr-d` as described above.

## ✍️ Feedback and Contributions

If you encounter any issues or have feedback on the plugin, feel free to open an issue on the [GitHub repository](https://github.com/threenine/obstrlish). 
