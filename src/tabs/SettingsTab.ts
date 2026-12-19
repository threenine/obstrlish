import {App, Notice, PluginSettingTab, Setting, SettingDefinition, SettingDefinitionItem, TextComponent} from "obsidian";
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
		// Rebuilds the definitions and redraws the tab after a change to which rows exist.
		this.refresh = () => this.update();
	}

	/**
	 * The tab's settings, in order. Obsidian draws the tab from these and indexes their names,
	 * descriptions and aliases for its settings search. Each row is drawn by its `render`
	 * callback, and rows that depend on the signer's state say when they are `visible`.
	 */
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			...this.signerDefinitions(),
			this.blossomDefinition(),
			this.articleIdentifierDefinition(),
			...this.publishingRelayDefinitions(),
		];
	}

	/** The remote signer section: connection status, connect options and signer relays. */
	private signerDefinitions(): SettingDefinition[] {
		const manager = this.plugin.signerManager;
		const connected = () => manager.status().kind === "remote";
		const remoteStatus = () => {
			const status = manager.status();
			return status.kind === "remote" ? status : null;
		};

		return [
			{
				name: "Remote signer",
				desc: `${REMOTE_SIGNER_DESC} ${BANCWR_HELP.before}${BANCWR_HELP.link}${BANCWR_HELP.after}`,
				aliases: ["NIP-46", "signer", "bunker", "Bancwr"],
				render: (setting) => {
					setting
						.setName("Remote signer")
						.setDesc(createFragment((desc) => {
							desc.appendText(REMOTE_SIGNER_DESC);
							desc.createEl("br");
							desc.appendText(BANCWR_HELP.before);
							desc.createEl("a", {text: BANCWR_HELP.link, href: BANCWR_URL});
							desc.appendText(BANCWR_HELP.after);
						}))
						.setHeading();
				},
			},
			{
				name: "Connected",
				desc: "The Nostr identity you publish as, and the relays used to reach your signer.",
				aliases: ["disconnect", "npub", "signer"],
				visible: connected,
				render: (setting) => {
					const status = remoteStatus();
					if (!status) return;
					setting
						.setName("Connected")
						.setDesc(`Publishing as ${nip19.npubEncode(status.userPubkey)} through ${status.relays.join(", ")}`)
						.addButton((button) =>
							button
								.setButtonText("Disconnect")
								.setDestructive()
								.onClick(async () => {
									button.setDisabled(true);
									await manager.disconnect();
									new Notice("Remote signer disconnected");
									this.refresh();
								}),
						);
				},
			},
			{
				name: "Reconnect to save drafts",
				desc: RECONNECT_FOR_DRAFTS_DESC,
				aliases: ["drafts", "permissions"],
				visible: () => connected() && !manager.canSaveDrafts(),
				render: (setting) => {
					setting.setName("Reconnect to save drafts").setDesc(RECONNECT_FOR_DRAFTS_DESC);
				},
			},
			{
				name: "Connection ended",
				desc: CONNECTION_ENDED_DESC,
				aliases: ["disconnect", "signer", "not connected", "expired", "revoked"],
				visible: () => manager.status().kind === "remote-ended",
				render: (setting) => {
					setting
						.setName("Connection ended")
						.setDesc(CONNECTION_ENDED_DESC)
						.addButton((button) =>
							button
								.setButtonText("Disconnect")
								.setDestructive()
								.onClick(async () => {
									button.setDisabled(true);
									await manager.disconnect();
									new Notice("Remote signer disconnected. Connect it again below.");
									this.refresh();
								}),
						);
				},
			},
			{
				name: "Not connected on this device",
				desc: OTHER_DEVICE_DESC,
				visible: () => manager.status().kind === "remote-unavailable",
				render: (setting) => {
					setting.setName("Not connected on this device").setDesc(OTHER_DEVICE_DESC);
				},
			},
			{
				name: "Connect with a bunker URI",
				desc: BUNKER_URI_HELP,
				aliases: ["bunker", "NIP-05", "signer"],
				visible: () => !connected(),
				render: (setting) => this.renderBunkerRow(setting),
			},
			{
				name: "Connect with a code",
				desc: CONNECT_CODE_DESC,
				aliases: ["nostrconnect", "QR code", "signer"],
				visible: () => !connected(),
				render: (setting) => {
					setting
						.setName("Connect with a code")
						.setDesc(CONNECT_CODE_DESC)
						.addButton((button) =>
							button
								.setButtonText("Show code")
								.onClick(() => new ConnectSigner(this.app, this.plugin, () => this.refresh()).open()),
						);
				},
			},
			{
				name: "Signer relays",
				desc: SIGNER_RELAYS_HELP,
				aliases: ["nostrconnect", "relays", "signer"],
				visible: () => !connected(),
				render: (setting) => this.renderSignerRelaysRow(setting),
			},
		];
	}

	private renderBunkerRow(setting: Setting): void {
		const manager = this.plugin.signerManager;
		let bunkerInput: TextComponent;
		setting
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
							new Notice(`❌ Could not connect: ${error instanceof Error ? error.message : String(error)}`);
							button.setDisabled(false);
						}
					}),
			);
		helpBelow(setting, BUNKER_URI_HELP);
	}

	private renderSignerRelaysRow(setting: Setting): void {
		setting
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
		helpBelow(setting, SIGNER_RELAYS_HELP);
	}

	/** The Blossom server the article images are uploaded to. */
	private blossomDefinition(): SettingDefinition {
		return {
			name: "Blossom server URL",
			desc: BLOSSOM_DESC,
			aliases: ["Blossom", "image server", "images", "upload"],
			render: (setting) => {
				setting
					.setName("Blossom server URL")
					.setDesc(BLOSSOM_DESC)
					.addText((text: TextComponent) => {
						text.setPlaceholder("https://blossom.server.com")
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
					});
			},
		};
	}

	/** How a new article's `d` identifier is chosen before the writer edits it in the publish dialog. */
	private articleIdentifierDefinition(): SettingDefinition {
		return {
			name: "Article identifier",
			desc: ARTICLE_IDENTIFIER_DESC,
			aliases: ["identifier", "d tag", "slug", "URL", "file name"],
			render: (setting) => {
				setting
					.setName("Article identifier")
					.setDesc(ARTICLE_IDENTIFIER_DESC)
					.addDropdown((dropdown) => {
						dropdown
							.addOption("random", "Random")
							.addOption("file-name", "From file name")
							.setValue(this.plugin.configuration.articleIdentifier)
							.onChange((value) => {
								if (value !== "random" && value !== "file-name") return;
								const previous = this.plugin.configuration.articleIdentifier;
								if (value === previous) return;
								this.plugin.configuration.articleIdentifier = value;
								this.saveAndConfirm("Article identifier saved", () => {
									this.plugin.configuration.articleIdentifier = previous;
									dropdown.setValue(previous);
								});
							});
					});
			},
		};
	}

	/**
	 * The writer's publishing relays, read-only: the write relays in their Nostr relay list. The
	 * rows depend on the lookup, so they are rebuilt from its current state each time.
	 */
	private publishingRelayDefinitions(): SettingDefinition[] {
		const heading: SettingDefinition = {
			name: "Publishing relays",
			desc: PUBLISHING_RELAYS_DESC,
			aliases: ["relays", "relay list", "NIP-65", "write relays"],
			render: (setting) => {
				setting.setName("Publishing relays").setDesc(PUBLISHING_RELAYS_DESC).setHeading();
			},
		};

		const status = this.plugin.signerManager.status();
		if (status.kind !== "remote" && status.kind !== "remote-ended") {
			return [heading, {
				name: "No signer connected",
				desc: NO_SIGNER_RELAYS_DESC,
				render: (setting) => {
					setting.setName("No signer connected").setDesc(NO_SIGNER_RELAYS_DESC);
				},
			}];
		}

		const pubkey = status.userPubkey;
		const service = this.plugin.nostrService;
		const result = service.lastRelayList(pubkey);

		if (this.lookingUpRelays || result === null) {
			return [heading, {
				name: "Looking up your relay list…",
				searchable: false,
				render: (setting) => {
					setting.setName("Looking up your relay list…");
					// The first time the tab is shown, start the lookup. The row already says so.
					if (!this.lookingUpRelays) void this.lookUpRelays(pubkey, false);
				},
			}];
		}

		const summaryName = result.kind !== "ok"
			? "No publishing relays"
			: result.relays.length === 1 ? "1 relay" : `${result.relays.length} relays`;
		const summaryDesc = result.kind !== "ok"
			? relayListProblem(result) ?? ""
			: "Refreshed each time you open the publish dialog.";
		const summary: SettingDefinition = {
			name: summaryName,
			desc: summaryDesc,
			searchable: false,
			render: (setting) => {
				setting
					.setName(summaryName)
					.setDesc(summaryDesc)
					.addButton((button) =>
						button
							.setIcon("refresh-cw")
							.setTooltip("Refresh your relay list")
							.onClick(() => void this.lookUpRelays(pubkey, true)),
					);
			},
		};
		if (result.kind !== "ok") return [heading, summary];

		return [heading, summary, ...result.relays.map((url): SettingDefinition => ({
			name: relayLabel(url),
			searchable: false,
			render: (setting) => {
				setting.setName(relayLabel(url)).setClass("obstrlish-relay-row");
			},
		}))];
	}

	/**
	 * Looks the writer's relay list up again and redraws the relay rows when it is done.
	 * `showProgress` redraws first to show the lookup running; a row that already says so passes false.
	 */
	private async lookUpRelays(pubkey: string, showProgress: boolean): Promise<void> {
		this.lookingUpRelays = true;
		if (showProgress) this.refresh();
		try {
			await this.plugin.nostrService.fetchWriteRelays(pubkey);
		} catch (error) {
			console.error("Nostrlish: looking up the relay list failed", error);
		} finally {
			this.lookingUpRelays = false;
			this.refresh();
		}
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

const REMOTE_SIGNER_DESC = "Nostrlish signs with a NIP-46 remote signer, such as Bancwr, Symudol, Amber or nsec.app. Your private key never leaves the signer.";
const RECONNECT_FOR_DRAFTS_DESC = "This connection was made before Nostrlish could save private drafts, so the signer was not asked for what they need. Disconnect and connect again to allow drafts. Publishing works as it is.";
const CONNECTION_ENDED_DESC = "Your signer has ended Nostrlish's connection: it was revoked, replaced or has expired, so the signer refuses to sign. Disconnect, then connect again with a new bunker URI or code.";
const OTHER_DEVICE_DESC = "A remote signer was connected on another device. Each device keeps its own connection; connect again here.";
const CONNECT_CODE_DESC = "Show a nostrconnect:// code to scan with a mobile signer, or to paste into your signer.";
const BLOSSOM_DESC = "URL of the Blossom server to connect to";
const ARTICLE_IDENTIFIER_DESC = "The identifier a new article starts with, which becomes the last part of its address and the natural URL slug on sites that show it. Random, or the note's file name in lowercase with hyphens. You can change it in the publish dialog until the article is first published or saved as a draft.";
const PUBLISHING_RELAYS_DESC = "Nostrlish publishes to the write relays in your Nostr relay list (NIP-65). To change them, edit your relay list in a Nostr client.";
const NO_SIGNER_RELAYS_DESC = "Connect a remote signer to see the relays your articles are published to.";

/**
 * Puts a setting's help text on its own line below the controls, instead of beside them, where a
 * wide input leaves it only a narrow column. The row needs the `obstrlish-stacked` class.
 *
 * The row's definition still gives the text as its `desc`, so the settings search finds it, but
 * Obsidian draws that `desc` beside the controls before calling `render`. It is cleared here, so
 * the text is shown once, below. Obsidian also keeps the row's element when the tab updates and
 * calls `render` on it again, so the help line from an earlier render is reused, not added again.
 */
function helpBelow(setting: Setting, text: string): void {
	setting.setDesc("");
	const help = setting.settingEl.querySelector<HTMLElement>(":scope > .obstrlish-setting-help")
		?? setting.settingEl.createDiv({cls: "setting-item-description obstrlish-setting-help"});
	help.setText(text);
}
