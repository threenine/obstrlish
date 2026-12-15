import {App, ButtonComponent, Modal, Notice, Platform, Setting} from "obsidian";
import {renderSVG} from "uqr";
import type NostrArticlePublishPlugin from "../../../main";
import type {PendingNostrConnect} from "../../services/signer/SignerManager";
import {describeRequestedPerms} from "../../services/signer/session";

/**
 * Shows a nostrconnect:// code as a QR code and text, and waits for the user's signer (a mobile
 * signer, Bancwr's "connect an app", or any NIP-46 signer) to answer it.
 */
export default class ConnectSigner extends Modal {
	private pending: PendingNostrConnect | null = null;
	private finished = false;

	constructor(app: App, private readonly plugin: NostrArticlePublishPlugin, private readonly onConnected: () => void) {
		super(app);
	}

	onOpen(): void {
		const {contentEl} = this;
		contentEl.empty();
		contentEl.addClass("obstrlish-connect-signer");

		new Setting(contentEl).setName("Connect a remote signer").setHeading();
		contentEl.createEl("p", {
			text: Platform.isMobile
				? "Open this code in a signer app on this device, scan it with a signer on another device, or copy it into your signer."
				: "Scan this code with your signer app, or copy it into your signer.",
		});
		contentEl.createEl("p", {
			text: `Nostrlish asks your signer to ${describeRequestedPerms()}. It does not ask to sign notes, messages or profile changes.`,
		});

		let pending: PendingNostrConnect;
		try {
			pending = this.plugin.signerManager.startNostrConnect();
		} catch (error) {
			contentEl.createEl("p", {text: `Could not create a connection code: ${messageOf(error)}`, cls: "mod-warning"});
			return;
		}
		this.pending = pending;

		const qr = contentEl.createDiv({cls: "obstrlish-qr"});
		const svg = new DOMParser().parseFromString(renderSVG(pending.uri, {border: 2}), "image/svg+xml").documentElement;
		qr.appendChild(contentEl.doc.importNode(svg, true));

		const uriField = contentEl.createEl("textarea", {cls: "obstrlish-connect-uri"});
		uriField.value = pending.uri;
		uriField.readOnly = true;
		uriField.rows = 4;

		const status = contentEl.createEl("p", {text: "Waiting for your signer…"});

		const buttons = new Setting(contentEl);
		if (Platform.isMobile) {
			// On a phone the signer is usually an app on the same device: hand it the code directly.
			buttons.addButton((button: ButtonComponent) =>
				button
					.setButtonText("Open in signer app")
					.setCta()
					.onClick(() => {
						contentEl.win.open(pending.uri);
					}),
			);
		}
		buttons
			.addButton((button: ButtonComponent) =>
				button.setButtonText("Copy code").onClick(async () => {
					await navigator.clipboard.writeText(pending.uri);
					new Notice("Connection code copied");
				}),
			)
			.addButton((button: ButtonComponent) => button.setButtonText("Cancel").onClick(() => this.close()));

		pending.done.then(
			() => {
				this.finished = true;
				new Notice("✅ Remote signer connected");
				this.onConnected();
				this.close();
			},
			(error) => {
				if (this.finished) return;
				this.finished = true;
				status.setText(`The signer did not connect: ${messageOf(error)}. Close this window and try again.`);
			},
		);
	}

	onClose(): void {
		if (!this.finished) {
			this.finished = true;
			this.pending?.cancel();
		}
		this.contentEl.empty();
	}
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
