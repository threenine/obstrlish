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
Obstrlish asks the signer only for permission to sign long-form articles (kind `30023`) and Blossom image uploads
(kind `24242`).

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

### Relay Configuration
By the default the plugin is automatically configured to connect to a number of popular relays to enable publishing However,
you can also update the plugin to use any of your preferred relays

To configure your relays Toggle the relay configuration. This will reveal a panel, where you can edit and refresh the
connections to the Relays.  You can add additional relays you would like to connect too.

![Relay Configuration](images/relay-configuration.png)



## 📰  Publish Articles

To publish articles you can simply click the Newspaper Icon that will appear in your Ribbon Tray on 
![Publish Articles](images/publish.png)

![Publish](images/publishing.png)

## ✍️ Feedback and Contributions

If you encounter any issues or have feedback on the plugin, feel free to open an issue on the [GitHub repository](https://github.com/threenine/obstrlish). 
