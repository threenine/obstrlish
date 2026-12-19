import {Notice, Plugin} from 'obsidian';
import {SettingsTab} from './src/tabs/SettingsTab';
import {NostrPublishConfiguration} from './src/types';
import NostrService from "./src/services/NostrService";
import Publish from "./src/modals/Publish";
import {createNewArticle} from "./src/commands/newArticle";
import {SignerManager} from "./src/services/signer/SignerManager";
import {DEFAULT_SIGNER_RELAYS} from "./src/services/signer/session";
import {LEGACY_KEY_REMOVED_NOTICE, migrateSettings} from "./src/migration";

export default class NostrArticlePublishPlugin extends Plugin {
	configuration: NostrPublishConfiguration
	nostrService: NostrService;
	signerManager: SignerManager;
	settingsTab: SettingsTab;

	async onload() {
		await this.loadConfiguration();
		this.signerManager = new SignerManager(this);
		try {
			await this.signerManager.restore();
		} catch (error) {
			console.error("Nostrlish: could not restore the remote signer", error);
		}
		this.startService();
		this.settingsTab = new SettingsTab(this.app, this);
		this.addSettingTab(this.settingsTab);

		// Needs no signer: writing comes before publishing.
		this.addCommand({
			id: "new-article",
			name: "New Nostr article",
			callback: () => void createNewArticle(this.app),
		});

		this.addRibbonIcon('newspaper', 'Publish to Nostr', async () => {
			if (!this.signerManager.isReady()) {
				new Notice("Connect a remote signer in the Nostrlish settings before publishing.");
				this.openSettings();
				return;
			}

			const file = this.app.workspace.getActiveFile()
			if (file) {
				new Publish(this.app, this.nostrService, file, this).open()
			}
		});
	}

	onunload() {
		this.nostrService?.close();
		// Obsidian does not wait for unload, so the signer closes in the background.
		this.signerManager?.close().catch((error) => {
			console.warn("Nostrlish: closing the signer failed", error);
		});
	}

	startService() {
		this.nostrService = new NostrService(this);
	}

	/** Opens Nostrlish's settings tab. */
	openSettings() {
		// The setting API is not in Obsidian's public typings.
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		if (setting) {
			setting.open();
			setting.openTabById(this.manifest.id);
		}
	}

	async loadConfiguration() {
		const migration = migrateSettings(await this.loadData());
		this.configuration = Object.assign({}, {
			signer: null,
			signerRelays: [...DEFAULT_SIGNER_RELAYS],
			blossomServerURL: "",
			articleIdentifier: "random" as const,
			statusBarEnabled: true
		}, migration.data);
		if (this.configuration.articleIdentifier !== "random" && this.configuration.articleIdentifier !== "file-name") {
			this.configuration.articleIdentifier = "random";
		}
		if (migration.changed) {
			await this.saveConfiguration();
		}
		if (migration.removedKey) {
			new Notice(LEGACY_KEY_REMOVED_NOTICE, 0);
		}
	}

	async saveConfiguration() {
		await this.saveData(this.configuration);
	}
}
