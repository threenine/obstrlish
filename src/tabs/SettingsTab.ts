import {App, Notice, PluginSettingTab, Setting, TextComponent} from "obsidian";
import NostrArticlePublishPlugin from "../../main";
import {blossomUrlProblem} from "../services/blossom";
import {nip19} from "nostr-tools";
import ConnectSigner from "../modals/ConnectSigner";
import {isRelayUrl, signerRelaysOrDefault} from "../services/signer/session";
import {relayLabel, relayListProblem} from "../services/relayList";
import {BANCWR_HELP, BANCWR_URL, BUNKER_URI_HELP, SIGNER_RELAYS_HELP} from "./signerHelp";

export class SettingsTab extends PluginSettingTab {
	plugin: NostrArticlePublishPlugin;
	private readonly refresh: () => void;
	private lookingUpRelays = false;

	constructor(app: App, plugin: NostrArticlePublishPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		this.refresh = () => this.display();
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();

		this.displaySigner(containerEl);

		new Setting(containerEl)
			.setName('Blossom server URL')
			.setDesc('URL of the Blossom server to connect to')
			.addText((text: TextComponent) => {
				text.setPlaceholder('https://blossom.server.com')
					.setValue(this.plugin.configuration.blossomServerURL);
				text.inputEl.addClass("obstrlish-wide-input");
				// Checked and saved when you leave the field, not on every keystroke.
				text.inputEl.addEventListener("blur", () => {
					const value = text.getValue().trim();
					if (value === this.plugin.configuration.blossomServerURL) return;
					const problem = blossomUrlProblem(value);
					if (problem) {
						new Notice(`${problem} The address was not saved.`);
						return;
					}
					text.setValue(value);
					const previous = this.plugin.configuration.blossomServerURL;
					this.plugin.configuration.blossomServerURL = value;
					// On failure, go back to the saved address, so leaving the field again retries the save.
					this.saveAndConfirm("Blossom server URL saved", () => {
						this.plugin.configuration.blossomServerURL = previous;
					});
				});
			})
		;

		this.displayPublishingRelays(containerEl);
	}

	/** The writer's publishing relays, read-only: the write relays in their Nostr relay list. */
	private displayPublishingRelays(containerEl: HTMLElement): void {
		new Setting(containerEl)
			.setName("Publishing relays")
			.setDesc("Nostrlish publishes to the write relays in your Nostr relay list (NIP-65). To change them, edit your relay list in a Nostr client.")
			.setHeading();

		const status = this.plugin.signerManager.status();
		if (status.kind !== "remote") {
			new Setting(containerEl)
				.setName("No signer connected")
				.setDesc("Connect a remote signer to see the relays your articles are published to.");
			return;
		}

		const pubkey = status.userPubkey;
		const service = this.plugin.nostrService;
		const lookUp = async () => {
			this.lookingUpRelays = true;
			this.refresh();
			try {
				await service.fetchWriteRelays(pubkey);
			} finally {
				this.lookingUpRelays = false;
				this.refresh();
			}
		};

		if (this.lookingUpRelays) {
			new Setting(containerEl).setName("Looking up your relay list…");
			return;
		}

		const result = service.lastRelayList(pubkey);
		if (result === null) {
			void lookUp();
			return;
		}

		const summary = new Setting(containerEl)
			.addButton((button) =>
				button
					.setIcon("refresh-cw")
					.setTooltip("Refresh your relay list")
					.onClick(() => void lookUp()),
			);

		if (result.kind !== "ok") {
			summary.setName("No publishing relays").setDesc(relayListProblem(result) ?? "");
			return;
		}

		summary
			.setName(result.relays.length === 1 ? "1 relay" : `${result.relays.length} relays`)
			.setDesc("Refreshed each time you open the publish dialog.");
		for (const url of result.relays) {
			new Setting(containerEl).setName(relayLabel(url)).setClass("obstrlish-relay-row");
		}
	}

	/** The remote signer section: connection status, connect options and signer relays. */
	private displaySigner(containerEl: HTMLElement): void {
		const manager = this.plugin.signerManager;
		const status = manager.status();

		new Setting(containerEl)
			.setName("Remote signer")
			.setDesc(createFragment((desc) => {
				desc.appendText("Nostrlish signs with a NIP-46 remote signer, such as Bancwr, Symudol, Amber or nsec.app. Your private key never leaves the signer.");
				desc.createEl("br");
				desc.appendText(BANCWR_HELP.before);
				desc.createEl("a", {text: BANCWR_HELP.link, href: BANCWR_URL});
				desc.appendText(BANCWR_HELP.after);
			}))
			.setHeading();

		if (status.kind === "remote") {
			new Setting(containerEl)
				.setName("Connected")
				.setDesc(`Publishing as ${nip19.npubEncode(status.userPubkey)} through ${status.relays.join(", ")}`)
				.addButton((button) =>
					button
						.setButtonText("Disconnect")
						.setWarning()
						.onClick(async () => {
							button.setDisabled(true);
							await manager.disconnect();
							new Notice("Remote signer disconnected");
							this.refresh();
						}),
				);
			if (!manager.canSaveDrafts()) {
				new Setting(containerEl)
					.setName("Reconnect to save drafts")
					.setDesc("This connection was made before Nostrlish could save private drafts, so the signer was not asked for what they need. Disconnect and connect again to allow drafts. Publishing works as it is.");
			}
			return;
		}

		if (status.kind === "remote-unavailable") {
			new Setting(containerEl)
				.setName("Not connected on this device")
				.setDesc("A remote signer was connected on another device. Each device keeps its own connection; connect again here.");
		}

		let bunkerInput: TextComponent;
		const bunkerRow = new Setting(containerEl)
			.setName("Connect with a bunker URI")
			.setClass("obstrlish-stacked")
			.addText((text: TextComponent) => {
				bunkerInput = text;
				text.setPlaceholder("bunker://…");
			})
			.addButton((button) =>
				button
					.setButtonText("Connect")
					.setCta()
					.onClick(async () => {
						const value = bunkerInput.getValue();
						if (!value.trim()) {
							new Notice("Paste a bunker:// URI first.");
							return;
						}
						button.setDisabled(true);
						try {
							await manager.connectWithBunker(value);
							new Notice("✅ Remote signer connected");
							this.refresh();
						} catch (error) {
							console.error("Nostrlish: connecting the remote signer failed", error);
							new Notice(`❌ Could not connect: ${error instanceof Error ? error.message : error}`);
							button.setDisabled(false);
						}
					}),
			);
		helpBelow(bunkerRow, BUNKER_URI_HELP);

		new Setting(containerEl)
			.setName("Connect with a code")
			.setDesc("Show a nostrconnect:// code to scan with a mobile signer, or to paste into your signer.")
			.addButton((button) =>
				button
					.setButtonText("Show code")
					.onClick(() => new ConnectSigner(this.app, this.plugin, () => this.refresh()).open()),
			);

		const relaysRow = new Setting(containerEl)
			.setName("Signer relays")
			.setClass("obstrlish-stacked")
			.addText((text: TextComponent) => {
				text.setValue(signerRelaysOrDefault(this.plugin.configuration.signerRelays).join(", "));
				text.inputEl.addEventListener("blur", () => {
					const relays = text.getValue().split(",").map((r) => r.trim()).filter((r) => r.length > 0);
					if (relays.length === 0 || !relays.every(isRelayUrl)) {
						new Notice("Signer relays must be wss:// URLs.");
						return;
					}
					const previous = this.plugin.configuration.signerRelays;
					this.plugin.configuration.signerRelays = relays;
					this.saveAndConfirm("Signer relays saved", () => {
						this.plugin.configuration.signerRelays = previous;
					});
				});
			});
		helpBelow(relaysRow, SIGNER_RELAYS_HELP);
	}

	/**
	 * Saves the settings, then confirms with `message`. If the save fails, says so and runs
	 * `undo`, which puts back the value that is still saved, so trying again saves it afresh.
	 */
	private saveAndConfirm(message: string, undo: () => void): void {
		this.plugin.saveConfiguration().then(
			() => new Notice(message),
			(error) => {
				undo();
				console.error("Nostrlish: saving the settings failed", error);
				new Notice("The settings could not be saved. Try again.");
			},
		);
	}
}

/**
 * Puts a setting's help text on its own line below the controls, instead of beside them, where a
 * wide input leaves it only a narrow column. The row needs the `obstrlish-stacked` class.
 */
function helpBelow(setting: Setting, text: string): void {
	setting.settingEl.createDiv({cls: "setting-item-description obstrlish-setting-help", text});
}
