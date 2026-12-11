import {Notice, Plugin} from 'obsidian';
import {SettingsTab} from './src/tabs/SettingsTab';
import {NostrPublishConfiguration} from './src/types';
import NostrService from "./src/services/NostrService";
import {DEFAULT_EXPLICIT_RELAY_URLS} from "./src/utilities";
import Publish from "./src/modals/Publish";
import {SignerManager} from "./src/services/signer/SignerManager";
import {DEFAULT_SIGNER_RELAYS} from "./src/services/signer/session";
import {LEGACY_KEY_REMOVED_NOTICE, migrateLegacyKey} from "./src/migration";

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
			console.error("Obstrlish: could not restore the remote signer", error);
		}
		this.startService();
		this.settingsTab = new SettingsTab(this.app, this);
		this.addSettingTab(this.settingsTab);

		this.addRibbonIcon('newspaper', 'Publish to Nostr', async () => {
			if (!this.signerManager.isReady()) {
				new Notice("Connect a remote signer in the Obstrlish settings before publishing.");
				this.openSettings();
				return;
			}

			const file = this.app.workspace.getActiveFile()
			if (file) {
				if (this.nostrService.Connected()) {
					new Publish(this.app, this.nostrService, file, this).open()
				} else {
					new Notice("Not connected to any relays. Check the relay configuration in the Obstrlish settings.");
				}
			}
		});
	}

	async onunload() {
		await this.signerManager?.close();
	}

	startService() {
		this.nostrService = new NostrService(this, this.app, this.configuration);
	}

	/** Opens Obstrlish's settings tab. */
	openSettings() {
		// The setting API is not in Obsidian's public typings.
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		if (setting) {
			setting.open();
			setting.openTabById(this.manifest.id);
		}
	}

	async loadConfiguration() {
		const migration = migrateLegacyKey(await this.loadData());
		this.configuration = Object.assign({}, {
			signer: null,
			signerRelays: [...DEFAULT_SIGNER_RELAYS],
			relayConfigurationEnabled: false,
			relayURLs: DEFAULT_EXPLICIT_RELAY_URLS,
			blossomServerURL: "",
			statusBarEnabled: true
		}, migration.data);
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
