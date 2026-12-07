import {App, ButtonComponent, Notice, PluginSettingTab, Setting, TextComponent} from "obsidian";
import NostrArticlePublishPlugin from "../../main";
import {validatePrivateKey, validateURL} from "../utilities";
import {nip19} from "nostr-tools";
import ConnectSigner from "../modals/ConnectSigner";
import {isRelayUrl, signerRelaysOrDefault} from "../services/signer/session";

export class SettingsTab extends PluginSettingTab {
	plugin: NostrArticlePublishPlugin;
	private readonly refresh: () => void;
	private relayUrlInput: TextComponent;

	constructor(app: App, plugin: NostrArticlePublishPlugin) {
		super(app, plugin);
		this.plugin = plugin;
		this.refresh = () => this.display();
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();

		this.displaySigner(containerEl);

		let privateKeyField: HTMLInputElement;

		// Private Key (deprecated, removed in threenine/workspace#97)
		new Setting(containerEl)
			.setName('Nostr private key (deprecated)')
			.setDesc(this.plugin.signerManager.status().kind === "remote"
				? "Not used: your remote signer signs instead. Pasted keys are no longer supported from the next release; clear this field."
				: "Deprecated and stored unencrypted in your vault. Connect a remote signer above instead; pasted keys will not be supported from the next release.")
			.addText((text: TextComponent) => {
				text.setPlaceholder('nsec1..............')
				.setValue(this.plugin.configuration.privateKey)
				.onChange(async (value) => {
					if (validatePrivateKey(value)) {
						this.plugin.configuration.privateKey = value;
						await this.plugin.saveConfiguration();
						await this.plugin.signerManager.restore();
						new Notice("Private key saved!");
					}else {
						new Notice("The private key is not valid");
					}
				});
				privateKeyField = text.inputEl;
				privateKeyField.type = "password";
				privateKeyField.style.width = "400px";
				})
			.addButton((button) =>
				button
					.setTooltip("Copy private key")
					.setIcon("copy")
					.onClick(() => {
						if (privateKeyField) {
							navigator.clipboard.writeText(
								privateKeyField.value
							);
							new Notice("🔐 Private Key Copied to clipboard");
						}
					})
			)
		// end private key
		new Setting(containerEl)
			.setName('Blossom Server URL')
			.setDesc('URL of the Blossom server to connect to')
			.addText((text: TextComponent) => {
				text.setPlaceholder('https://blossom.server.com')
				.setValue(this.plugin.configuration.blossomServerURL)
				.onChange(async (value) => {
					if (validateURL(value)) {
						this.plugin.configuration.blossomServerURL = value;
						await this.plugin.saveConfiguration();
						new Notice("Blossom server URL saved!");
					}else {
						new Notice("The Blossom server URL is not valid");
					}
				});
				text.inputEl.style.width = "400px";
			})
		;

		// Configure relays
		new Setting(containerEl)
			.setName("Relay Configuration")
			.setDesc("Edit relay configuration to refresh connection to relays")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.configuration.relayConfigurationEnabled)
					.onChange(async (value) => {
						this.plugin.configuration.relayConfigurationEnabled = value;
						await this.plugin.saveConfiguration();
						this.refresh();
					})
			);
		// end configure relays
		// Manage Relays


		if (this.plugin.configuration.relayConfigurationEnabled) {
			containerEl.createEl("h5", { text: "Relay Configuration" });
			new Setting(this.containerEl)
				.setName("Reconnect to relays ")
				.setDesc("Refresh connection to relays")
				.addButton((btn: ButtonComponent) => {
					btn.setIcon("reset");
					btn.setCta();
					btn.setTooltip("Reconnect to relays");
					btn.onClick(async () => {
						new Notice(`Attempting to reconnect to relays...`);
						this.refresh();
						await this.plugin.nostrService.relaysConnect();
					});
				});
			new Setting(this.containerEl)
				.setDesc("Add a relay URL to settings")
				.setName("Add Relay")
				.addText((relayUrlInput) => {
					relayUrlInput.setPlaceholder("wss://relay.domain.com");
					relayUrlInput.onChange(() => {
						this.relayUrlInput = relayUrlInput;
					});
				})
				.addButton((btn) => {
					btn.setIcon("plus");
					btn.setCta();
					btn.setTooltip("Add this relay");
					btn.onClick(async () => {
						try {
							const addedRelayUrl = this.relayUrlInput.getValue();
							if (validateURL(addedRelayUrl)) {
								this.plugin.configuration.relayURLs.push(
									addedRelayUrl
								);
								await this.plugin.saveConfiguration();
								new Notice(
									`Added ${addedRelayUrl} to relay configuration.`
								);
								new Notice(`Re-connecting to Nostr...`);
								this.refresh();
								await this.plugin.nostrService.relaysConnect();
								this.relayUrlInput.setValue("");
							} else {
								new Notice("Invalid URL added");
							}
						} catch {
							new Notice("The relay url could not be added.");
						}
					});
				});

			for (const [i, url] of this.plugin.configuration.relayURLs.entries()) {
				new Setting(this.containerEl)
					.setDesc(
						`${this.plugin.nostrService.relayInformation(url)
							? "connected"
							: "disconnected"
						}`
					)
					.setName(
						`${this.plugin.nostrService.relayInformation(url)
							? "🟢"
							: "🔴"
						}  ${url} `
					)
					.addButton((btn) => {
						btn.setIcon("trash");
						btn.setTooltip("Remove this relay");
						btn.onClick(async () => {
							if (
								confirm(
									"Are you sure you want to delete this relay? This cannot be undone."
								)
							) {
								this.plugin.configuration.relayURLs.splice(i, 1);
								await this.plugin.saveConfiguration();
								this.refresh();
								new Notice("Relay successfully deleted.");
								new Notice(`Re-connecting to Nostr...`);
								await this.plugin.nostrService.relaysConnect();
							}
						});
					});
			}
		}
	}

	/** The remote signer section: connection status, connect options and signer relays. */
	private displaySigner(containerEl: HTMLElement): void {
		const manager = this.plugin.signerManager;
		const status = manager.status();

		new Setting(containerEl)
			.setName("Remote signer")
			.setDesc("Obstrlish signs with a NIP-46 remote signer, such as Bancwr, Symudol, Amber or nsec.app. Your private key never leaves the signer.")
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
			return;
		}

		if (status.kind === "remote-unavailable") {
			new Setting(containerEl)
				.setName("Not connected on this device")
				.setDesc("A remote signer was connected on another device. Each device keeps its own connection; connect again here.");
		}

		let bunkerInput: TextComponent;
		new Setting(containerEl)
			.setName("Connect with a bunker URI")
			.setDesc("Paste the bunker:// URI from your signer, or a NIP-05 address that names one.")
			.addText((text: TextComponent) => {
				bunkerInput = text;
				text.setPlaceholder("bunker://…");
				text.inputEl.style.width = "400px";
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
							console.error("Obstrlish: connecting the remote signer failed", error);
							new Notice(`❌ Could not connect: ${error instanceof Error ? error.message : error}`);
							button.setDisabled(false);
						}
					}),
			);

		new Setting(containerEl)
			.setName("Connect with a code")
			.setDesc("Show a nostrconnect:// code to scan with a mobile signer, or to paste into your signer.")
			.addButton((button) =>
				button
					.setButtonText("Show code")
					.onClick(() => new ConnectSigner(this.app, this.plugin, () => this.refresh()).open()),
			);

		new Setting(containerEl)
			.setName("Signer relays")
			.setDesc("Relays named in the connection code, comma separated. Your signer must be able to reach them.")
			.addText((text: TextComponent) => {
				text.setValue(signerRelaysOrDefault(this.plugin.configuration.signerRelays).join(", "));
				text.inputEl.style.width = "400px";
				text.inputEl.addEventListener("blur", async () => {
					const relays = text.getValue().split(",").map((r) => r.trim()).filter((r) => r.length > 0);
					if (relays.length === 0 || !relays.every(isRelayUrl)) {
						new Notice("Signer relays must be wss:// URLs.");
						return;
					}
					this.plugin.configuration.signerRelays = relays;
					await this.plugin.saveConfiguration();
					new Notice("Signer relays saved");
				});
			});
	}
}
