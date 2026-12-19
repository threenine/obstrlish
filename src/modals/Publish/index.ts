import {App, Modal, Notice, Setting, TextAreaComponent, TextComponent, TFile} from "obsidian";
import NostrArticlePublishPlugin from "../../../main";
import NostrService, {PublishOutcome} from "../../services/NostrService";
import type {ArticleFields} from "../../services/signer/events";
import {describePublishOutcome, relayLabel, relayListProblem} from "../../services/relayList";
import ImageUploadService from "../../services/ImageUploadService";
import {basename, extname} from "../../services/vaultPaths";
import {isSignerProblem, SIGNER_ENDED_NOTICE, SignerReplyMissedError} from "../../services/signer/errors";
import {stringListProperty, stringProperty} from "../../services/frontmatter";
import {
	applyPublishedState,
	defaultIdentifier,
	DraftState,
	identifierProblem,
	nextDraftState,
	nextPublishedState,
	planPublish,
	PUBLISHED_PROPERTIES,
	PublishedState,
	readPublishedState,
	slugifyIdentifier,
	STATUS_PROPERTY,
} from "../../services/publishedState";

const DRAFT_RECONNECT_NOTICE =
	"Reconnect your remote signer to save drafts. This connection was made before Nostrlish could save drafts, " +
	"so the signer was not asked for what they need. Disconnect it in the Nostrlish settings and connect it again. " +
	"You can still publish.";


export default class Publish extends Modal {
	plugin: NostrArticlePublishPlugin;
	private imageUploadService: ImageUploadService;
	private closed = false;

	constructor(app: App, private nostrService: NostrService, private file: TFile, plugin: NostrArticlePublishPlugin) {
		super(app);
		this.plugin = plugin;
		this.imageUploadService = new ImageUploadService(plugin);
	}

	async onOpen() {
		const {contentEl} = this;
		contentEl.empty();

		if (!this.plugin.signerManager.isReady()) {
			new Notice("Connect a remote signer in the Nostrlish settings before publishing.");
			this.close();
			this.plugin.openSettings();
			return;
		}

		if (this.file.extension !== "md") {
			new Notice(`❌ ${this.file.extension} cannot be published. Only MarkDown (.md) files are supported.`)
			this.close()
			return;
		}

		// The writer's relay list decides where the article goes. Look it up before anything is
		// signed: without one, nothing is uploaded, signed or sent.
		const status = this.plugin.signerManager.status();
		if (status.kind !== "remote" && status.kind !== "remote-ended") {
			new Notice("Connect a remote signer in the Nostrlish settings before publishing.");
			this.close();
			return;
		}
		if (status.kind === "remote-ended") {
			// Still opens: a writer who reconnected in the signer itself can carry on.
			new Notice(SIGNER_ENDED_NOTICE, 15_000);
		}
		const userPubkey = status.userPubkey;
		contentEl.createEl("p", {text: "Looking up your Nostr relay list…"});
		const relayList = await this.nostrService.fetchWriteRelays(userPubkey);
		if (this.closed) return;
		if (relayList.kind !== "ok") {
			new Notice(`❌ ${relayListProblem(relayList)}`, 15_000);
			this.close();
			return;
		}
		let publishRelays = relayList.relays;
		contentEl.empty();

		let articleTags: string[] = [];
		const extractor = new ArticleExtractor(this.app)

		const doc = await extractor.extract(this.file);
       if(doc.tags !== undefined) {
		   for (const tag of doc.tags) {
			   articleTags.push(tag);
		   }
       }

		// What publishing this note does: a new article, or an edit of the one it already published.
		// A new article starts with the identifier the settings choose; a hand-set `nostr-d` wins.
		const identifierMode = this.plugin.configuration.articleIdentifier;
		const plan = planPublish(doc.published, userPubkey, () => defaultIdentifier(identifierMode, this.file.basename));
		const publishLabel = plan.mode === "update" ? "Publish update" : "Publish";

		new Setting(contentEl)
			.setDesc("To publish your article to nostr, ensure the following metadata is completed")
			.setClass("publish-modal-title")
			.setHeading().setName(publishLabel).setClass("publish-modal-title")
		;
		contentEl.createEl("p", {text: describePlan(plan.mode, doc.published), cls: "publish-status"});

		// The article's `d` identifier. It can be chosen only before the article is first published
		// or saved as a draft: changing it afterwards would make a different article.
		const identifierEditable = plan.mode === "new-identity" || (plan.mode === "new" && doc.published?.status !== "draft");
		contentEl.createEl("p", {text: "Identifier", cls: "input-label"});
		const identifierText = new TextComponent(contentEl)
			.setValue(plan.identifier)
			.setDisabled(!identifierEditable);
		identifierText.inputEl.classList.add("text-box");
		const identifierHelp = contentEl.createEl("p", {cls: "setting-item-description publish-identifier-help"});
		const identifierHint = !identifierEditable
			? (plan.mode === "update"
				? "Fixed: it is part of the article's address, so changing it would publish a different article."
				: "Fixed when the draft was saved: publishing uses the draft's identifier.")
			: "The last part of the article's address, and its URL slug on sites that show it. It cannot be changed once the article is published or saved as a draft." +
				(doc.published?.preset !== true && identifierMode === "file-name" && identifierProblem(slugifyIdentifier(this.file.basename)) !== null
					? " The file name gives no usable identifier, so this one is random."
					: "");
		const showIdentifierHelp = () => {
			const problem = identifierEditable ? identifierProblem(identifierText.getValue().trim()) : null;
			identifierHelp.setText(problem ?? identifierHint);
			identifierHelp.toggleClass("mod-warning", problem !== null);
		};
		identifierText.onChange(showIdentifierHelp);
		showIdentifierHelp();

		contentEl.createEl("p", {text: `Title`, cls: 'input-label'});
		const titleText = new TextComponent(contentEl)
			.setPlaceholder(`${doc.title}`)
			.setValue(`${doc.title || this.file.basename}`)
		;
        titleText.inputEl.classList.add("text-box");


		contentEl.createEl("p", {text: `Summary`, cls: 'input-label'});
		const summaryText = new TextAreaComponent(contentEl)
			.setPlaceholder("A brief summary of the article")
			.setValue(doc.summary);

		summaryText.inputEl.classList.add("multiline-text-box");

		summaryText.inputEl.classList.add("publish-modal-input");

		// The feature image's URL. A published note keeps it, so an update needs no new upload.
		// A saved draft has its own image, which may differ from the published one or be none at all.
		let featureImagePath = doc.published?.draft?.image ?? doc.published?.image ?? "";

		// The file picker for the feature image: a hidden input in the dialog, so it is in the dialog's
		// own window when the dialog is in a pop-out. Cleared before each use, so choosing the same file
		// again still uploads it.
		const featureImageInput = contentEl.createEl("input", {type: "file", cls: "obstrlish-hidden", attr: {accept: "image/*"}});
		featureImageInput.addEventListener("change", () => {
			const file = featureImageInput.files?.[0];
			if (file) void uploadFeatureImage(file);
		});

		new Setting(contentEl)
			.setName("Feature image")
			.setDesc("For consistency across clients, use a 1024x470 image.")
			.setClass("input-label")
			.addButton((button) => {
					return button
						.setButtonText("Upload")
						.setIcon("upload")
						.setTooltip("Upload an image file for your article banner.")
						.onClick(() => {
							featureImageInput.value = "";
							featureImageInput.click();
						});
				}
			);

		// Shown and hidden with a class rather than inline styles, as Obsidian's plugin guidelines ask.
		const setVisible = (el: HTMLElement, visible: boolean) => el.toggleClass("obstrlish-hidden", !visible);

		const imagePreview = contentEl.createEl("img");
		imagePreview.addClass("image-preview");
		setVisible(imagePreview, false);


		const imageNameDiv = contentEl.createDiv();


		const clearImageButton = contentEl.createDiv({cls: "clear-image-button"});
		setVisible(clearImageButton, false);


		clearImageButton.textContent = "❌ Remove";

		function clearSelectedImage() {
			featureImagePath = "";
			imagePreview.src = "";
			setVisible(imagePreview, false);
			imageNameDiv.textContent = "";
			setVisible(imageNameDiv, false);
			setVisible(clearImageButton, false);
		}

		clearImageButton.addEventListener("click", clearSelectedImage);

		// Never rejects: a failed upload is reported and the image cleared.
		const uploadFeatureImage = async (file: File) => {
			imagePreview.src = URL.createObjectURL(file);
			setVisible(imagePreview, true);
			try {
				featureImagePath = await this.imageUploadService.uploadBinary(await file.arrayBuffer(), file.name);
				imageNameDiv.textContent = file.name;
				setVisible(imageNameDiv, true);
				setVisible(clearImageButton, true);
			} catch (e) {
				console.error("Nostrlish: uploading the feature image failed", e);
				new Notice(
					isSignerProblem(e)
						? `❌ The feature image was not uploaded. ${e.message}`
						: `❌ Feature image upload failed: ${e instanceof Error ? e.message : String(e)}`,
					isSignerProblem(e) ? 15_000 : undefined,
				);
				clearSelectedImage();
			}
		};

		if (featureImagePath !== "") {
			imagePreview.src = featureImagePath;
			setVisible(imagePreview, true);
			imageNameDiv.textContent = doc.published?.draft?.image
				? "The feature image saved with the draft. Upload another to replace it."
				: "The feature image this article was published with. Upload another to replace it.";
			setVisible(clearImageButton, true);
		}
		contentEl.createEl("hr");
		new Setting(contentEl).setName("Tags").setHeading();

		const badges = new TextComponent(contentEl).setPlaceholder(
			`Add a tag here and press enter`
		);

		badges.inputEl.addEventListener("keydown", (event) => {
			if (event.key === "Enter") {
				createBadge(badges.getValue());
			}
		});
       badges.inputEl.addClass("badge-box");


		const badgesContainer = contentEl.createDiv({cls: "badge-container"});
		articleTags.forEach((tag) => {
			const pillElement = createBadgeElement(tag);
			badgesContainer.appendChild(pillElement);
		});


		// A refresh and a publication never run together: the relay list a publication uses is
		// fixed when it starts, and a refresh cannot close the dialog underneath it.
		let refreshing = false;
		let publishing = false;
		let refreshButton: { setDisabled(disabled: boolean): unknown } | undefined;
		let publishButton: { setDisabled(disabled: boolean): unknown } | undefined;
		let draftButton: { setDisabled(disabled: boolean): unknown } | undefined;

		// The identifier to publish or save under, or null after telling the writer why it cannot be used.
		const chosenIdentifier = (): string | null => {
			if (!identifierEditable) return plan.identifier;
			const identifier = identifierText.getValue().trim();
			const problem = identifierProblem(identifier);
			if (problem !== null) {
				new Notice(`❌ ${problem}`);
				return null;
			}
			return identifier;
		};

		// Identifiers the writer has been warned about and chose to go ahead with.
		const confirmedIdentifiers = new Set<string>();
		// A new article whose address already holds one of the writer's articles replaces it. Checks
		// the write relays first; after a warning, the same button again goes ahead.
		const addressIsFree = async (identifier: string, relays: string[]): Promise<boolean> => {
			if (!identifierEditable || confirmedIdentifiers.has(identifier)) return true;
			const check = await this.nostrService.findArticle(userPubkey, identifier, relays);
			if (this.closed) return false;
			if (check.found) {
				confirmedIdentifiers.add(identifier);
				new Notice(
					`⚠️ You already have an article with the identifier "${identifier}" on your relays. ` +
					"Publishing this note under it replaces that article. Change the identifier, or select the button again to replace it.",
					15_000,
				);
				return false;
			}
			if (check.answeredBy.length === 0) {
				confirmedIdentifiers.add(identifier);
				new Notice(
					`⚠️ None of your write relays answered, so Nostrlish could not check whether you already have an article with the identifier "${identifier}". ` +
					"Select the button again to go ahead.",
					15_000,
				);
				return false;
			}
			return true;
		};

		contentEl.createEl("hr");
		new Setting(contentEl)
			.setName("Publishing to")
			.setDesc("The write relays in your Nostr relay list. To change them, edit your relay list in a Nostr client.")
			.setClass("input-label")
			.addExtraButton((button) => {
				refreshButton = button;
				button
					.setIcon("refresh-cw")
					.setTooltip("Refresh your relay list")
					.onClick(async () => {
						if (refreshing || publishing) return;
						refreshing = true;
						button.setDisabled(true);
						publishButton?.setDisabled(true);
						try {
							const refreshed = await this.nostrService.fetchWriteRelays(userPubkey);
							if (this.closed) return;
							if (refreshed.kind === "ok") {
								publishRelays = refreshed.relays;
								renderRelays();
								new Notice("Relay list refreshed");
							} else if (refreshed.kind === "none") {
								new Notice(`❌ ${relayListProblem(refreshed)}`, 15_000);
								this.close();
							} else {
								new Notice("Nostrlish could not refresh your relay list. The relays shown are from when you opened this dialog.");
							}
						} finally {
							refreshing = false;
							button.setDisabled(false);
							publishButton?.setDisabled(false);
						}
					});
			});
		const relayListEl = contentEl.createEl("ul", {cls: "publish-relay-list"});
		const renderRelays = () => {
			relayListEl.empty();
			for (const url of publishRelays) {
				relayListEl.createEl("li", {text: relayLabel(url)});
			}
		};
		renderRelays();

		// Uploads the images the note embeds and points the article at the uploaded copies. Used when
		// publishing and when saving a draft: the images are public either way.
		const uploadInlineImages = async () => {
			const imagePaths: string[] = [];
			const vaultResolvedLinks = this.app.metadataCache.resolvedLinks;
			if (vaultResolvedLinks[this.file.path]) {
				const fileContents = vaultResolvedLinks[this.file.path];
				for (const filePath of Object.keys(fileContents)) {
					if (isImagePath(filePath)) {
						imagePaths.push(filePath);
					}
				}
			}

			if (imagePaths.length > 0) {
				for (const imagePath of imagePaths) {
					const imageFile = this.app.vault.getAbstractFileByPath(imagePath);

					if (imageFile instanceof TFile) {
						try {
							const imageUrl = await this.imageUploadService.uploadImage(imageFile);
							doc.content = doc.content.split(`![[${imagePath}]]`).join(`![](${imageUrl}) `);
							doc.content = doc.content.split(`![[${basename(imagePath)}]]`).join(`![](${imageUrl}) `);

						} catch (e) {
							// A signer problem is not an upload problem: say what it is.
							if (isSignerProblem(e)) throw e;
							throw new Error(`Failed to upload image ${imagePath}: ${e instanceof Error ? e.message : e}`, {cause: e});
						}
					}
				}
			}
		};

		new Setting(this.contentEl)
			.addButton(btn => {
				btn.setButtonText("Cancel")
					.onClick(() => {
						this.close();
					});
			})
			.addButton((btn) => {
				draftButton = btn;
				btn
					.setButtonText("Save as draft")
					.setTooltip("Save this article to Nostr as a private draft that only you can read.")
					.onClick(async () => {
						if (refreshing || publishing) return;
						// A connection made before drafts existed did not ask the signer for what they need.
						if (!this.plugin.signerManager.canSaveDrafts()) {
							new Notice(DRAFT_RECONNECT_NOTICE, 15_000);
							return;
						}
						const identifier = chosenIdentifier();
						if (identifier === null) return;
						publishing = true;
						refreshButton?.setDisabled(true);
						publishButton?.setDisabled(true);
						const writeRelays = [...publishRelays];
						btn.setButtonText("Saving draft...")
							.setDisabled(true);

						try {
							if (!await addressIsFree(identifier, writeRelays)) return;
							// Drafts go to the writer's private relays when they have such a list, and
							// only there. Without one they go to the write relays; the text is
							// encrypted either way.
							const privateRelays = await this.nostrService.fetchPrivateRelays(userPubkey, writeRelays);
							if (privateRelays.kind === "unreadable") {
								new Notice(`❌ The draft was not saved, because Nostrlish could not read your private relay list. ${privateRelays.reason}`, 15_000);
								return;
							}
							const draftRelays = privateRelays.kind === "ok" ? privateRelays.relays : writeRelays;
							// The draft this save replaces, if this identity saved one under the same identifier.
							const earlier = doc.published?.draft ?? null;
							const replacedDraft = earlier !== null && earlier.identifier === identifier
								&& (earlier.author === null || earlier.author === userPubkey) ? earlier : null;

							await uploadInlineImages();

							const saved = {title: titleText.getValue(), summary: summaryText.getValue(), tags: [...articleTags]};
							const image = featureImagePath;
							const result = await this.nostrService.saveDraft({
								content: doc.content,
								...saved,
								image,
								identifier,
								publishedAt: plan.mode === "update" ? plan.publishedAt : null,
							}, draftRelays, replacedDraft?.savedAt ?? null);

							if (result.success) {
								// Record the draft in the note. Nothing is written when no relay accepted it.
								const state = nextDraftState(doc.published, result.event, image, result.accepted);
								try {
									await this.app.fileManager.processFrontMatter(this.file, (frontmatter: Record<string, unknown>) => {
										applyPublishedState(frontmatter, state, saved);
									});
								} catch (e) {
									console.error("Nostrlish: saving the draft details to the note failed", e);
									new Notice(
										`⚠️ ${this.file.basename} was saved as a draft, but its details could not be saved to the note. ` +
										(state.status === "published"
											// A published note keeps its status: marking it a draft would reset its publication date.
											? "The note still records the published article, so you can publish the update as usual. " +
												"The draft will not be removed when you do; it expires on its own."
											: `Add "${PUBLISHED_PROPERTIES.identifier}: ${state.identifier}" and "${STATUS_PROPERTY}: draft" to the note's properties, ` +
												"or publishing it later creates the article under a new identifier and leaves the draft behind."),
										0,
									);
								}
								new Notice(`✅ Saved ${this.file.basename} as a private draft. ${describePublishOutcome(result.accepted, result.failed)}`, 15_000);
								this.close();
							} else {
								new Notice(`❌ No relay accepted the draft of ${this.file.basename}. ${describePublishOutcome(result.accepted, result.failed)}`, 15_000);
							}
						} catch (error) {
							console.error("Saving the draft failed:", error);
							new Notice(
								isSignerProblem(error)
									? `❌ The draft was not saved. ${error.message}`
									: `❌ The draft was not saved: ${error instanceof Error ? error.message : error} ` +
									"If your signer refused, disconnect it in the Nostrlish settings and connect it again to allow drafts.",
								15_000,
							);
						} finally {
							publishing = false;
							refreshButton?.setDisabled(false);
							publishButton?.setDisabled(false);
							btn.setButtonText("Save as draft")
								.setDisabled(false);
						}
					});
			})
			.addButton((btn) => {
				publishButton = btn;
				btn
					.setButtonText(publishLabel)
					.setCta()
					.onClick(async () => {
						if (refreshing || publishing) return;
						const identifier = chosenIdentifier();
						if (identifier === null) return;
						publishing = true;
						refreshButton?.setDisabled(true);
						draftButton?.setDisabled(true);
						// The list this publication uses. It does not change once publishing starts.
						const relays = [...publishRelays];
						btn.setButtonText("Publishing...")
							.setDisabled(true);

						try {
							if (featureImagePath === "") {
								new Notice("❌  A Feature Image is required. Please upload an image file for your article feature banner.")
								btn.setButtonText(publishLabel)
									.setDisabled(false);
								return;
							}
							if (!await addressIsFree(identifier, relays)) {
								btn.setButtonText(publishLabel)
									.setDisabled(false);
								return;
							}
							await uploadInlineImages();

							const published = {title: titleText.getValue(), summary: summaryText.getValue(), tags: [...articleTags]};
							const image = featureImagePath;
							const result = await publish(this.nostrService, this.file, {
								content: doc.content,
								...published,
								image,
								identifier,
								publishedAt: plan.mode === "update" ? plan.publishedAt : null,
								previousCreatedAt: plan.mode === "update" ? plan.previousCreatedAt : null,
							}, relays);

							if (result.success) {
								// Record the article in the note, so the next publish is an edit of it.
								// Nothing is written when no relay accepted the article.
								// The article is public now, so its private draft is removed. A draft that
								// cannot be removed stays recorded, and the next publish tries again.
								let leftoverDraft: DraftState | null = null;
								if (doc.published?.draft) {
									leftoverDraft = await clearSavedDraft(doc.published.draft, relays);
									if (leftoverDraft !== null) {
										const otherIdentity = leftoverDraft.author !== null && leftoverDraft.author !== userPubkey;
										new Notice(
											`⚠️ ${this.file.basename} is published, but its private draft could not be removed` +
											(otherIdentity
												? ", because a different Nostr identity saved it. Only that identity can remove it. "
												: (leftoverDraft.relays.length > 0 ? ` from ${leftoverDraft.relays.map(relayLabel).join(", ")}. ` : ". ") +
													"Nostrlish will try again the next time you publish this note. ") +
											"The draft also expires on its own.",
											15_000,
										);
									}
								}
								const state = nextPublishedState(result.event, image, result.accepted, leftoverDraft);
								try {
									await this.app.fileManager.processFrontMatter(this.file, (frontmatter: Record<string, unknown>) => {
										applyPublishedState(frontmatter, state, published);
									});
								} catch (e) {
									console.error("Nostrlish: saving the published details to the note failed", e);
									new Notice(
										`⚠️ ${this.file.basename} was published, but its details could not be saved to the note. ` +
										`Add "${PUBLISHED_PROPERTIES.identifier}: ${state.identifier}" to the note's properties, ` +
										"or the next publish creates a second article.",
										0,
									);
								}
								const done = plan.mode === "update" ? "Updated" : "Published";
								new Notice(`✅ ${done} ${this.file.basename}. ${describePublishOutcome(result.accepted, result.failed)}`, 15_000);
								this.close();
							} else {
								new Notice(`❌ No relay accepted ${this.file.basename}. ${describePublishOutcome(result.accepted, result.failed)}`, 15_000);
								btn.setButtonText(publishLabel)
									.setDisabled(false);
							}
						} catch (error) {
							console.error("Nostrlish: publishing failed", error);
							new Notice(
								error instanceof SignerReplyMissedError
									? `❌ Nothing was published. ${error.message}`
									: `❌ ${error instanceof Error ? error.message : String(error)}`,
								isSignerProblem(error) ? 15_000 : undefined,
							);
							btn.setButtonText(publishLabel)
								.setDisabled(false);
						} finally {
							publishing = false;
							refreshButton?.setDisabled(false);
							draftButton?.setDisabled(false);
						}
					});
			}).setClass("publish-control-container");

		// Replaces a saved draft with a blank wrap on the relays that hold it. Returns null when every
		// one of them took the blank wrap, otherwise what is left of the draft, so it stays recorded
		// in the note and the next publish tries again.
		const clearSavedDraft = async (draft: DraftState, writeRelays: string[]): Promise<DraftState | null> => {
			try {
				// A draft belongs to the identity that saved it. A blank wrap signed by another one
				// would not replace it.
				if (draft.author !== null && draft.author !== userPubkey) return draft;
				if (!this.plugin.signerManager.canSaveDrafts()) return draft;

				// The relays recorded with the draft are where it is. Only a draft saved before they
				// were recorded falls back to where drafts go now.
				let holders = draft.relays;
				if (holders.length === 0) {
					const privateRelays = await this.nostrService.fetchPrivateRelays(userPubkey, writeRelays);
					if (privateRelays.kind === "unreadable") return draft;
					holders = privateRelays.kind === "ok" ? privateRelays.relays : writeRelays;
				}
				const result = await this.nostrService.clearDraft(draft.identifier, holders, draft.savedAt);
				// Removed only when every relay that holds the draft took the blank wrap.
				return result.failed.length === 0 ? null : {...draft, relays: result.failed};
			} catch (error) {
				console.error("Nostrlish: removing the draft failed", error);
				return draft;
			}
		};

		async function publish(service: NostrService, file: TFile, article: ArticleFields, relays: string[]): Promise<PublishOutcome> {
			try {
				return await service.publish(article, relays);
			} catch (error) {
				if (isSignerProblem(error)) throw error;
				throw new Error(`Failed to publish ${file.basename}: ${error instanceof Error ? error.message : error}`, {cause: error});
			}
		}

		function describePlan(mode: "new" | "update" | "new-identity", published: PublishedState | null): string {
			if (mode === "new-identity") {
				return published?.status === "draft"
					? "A different Nostr identity saved this note as a draft. The connected identity cannot replace or remove that draft, so saving or publishing now starts a new article of its own."
					: "This note was published by a different Nostr identity. Publishing now creates a new article under the connected identity.";
			}
			const savedAt = published?.draft?.savedAt;
			const draftSaved = savedAt != null ? ` on ${formatTime(savedAt)}` : "";
			if (mode === "new") {
				return published?.status === "draft"
					? `Private draft, saved to Nostr${draftSaved}. It has not been published. Publishing makes it public and removes the draft.`
					: "New article. It has not been published from this note before.";
			}
			const first = published?.publishedAt != null ? ` published on ${formatTime(published.publishedAt)}` : "";
			const last = published?.updatedAt != null ? `, last updated on ${formatTime(published.updatedAt)}` : "";
			const draft = published?.draft ? ` A private draft of changes was saved${draftSaved}.` : "";
			return `Update of an article${first}${last}. Publishing replaces it; it does not create a second article.${draft}`;
		}

		function formatTime(unixSeconds: number): string {
			return new Date(unixSeconds * 1000).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"});
		}

		function createBadgeElement(tag: string) {
			const pillElement = createDiv({cls: "badge", text: tag});
			const deleteButton = createDiv({cls: "remove", text: "x"});

			deleteButton.addEventListener("click", () => {
				articleTags = articleTags.filter((t) => t !== tag);
				pillElement.remove();
			});

			pillElement.appendChild(deleteButton);
			return pillElement;
		}

		function createBadge(name: string) {
			if (name.trim() === "") return;
			articleTags.push(name.trim());
			const badge = createBadgeElement(name.trim());
			badgesContainer.appendChild(badge);
			badges.setValue("");
		}

		function isImagePath(filePath: string): boolean {
			const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.svg'];
			const ext = extname(filePath).toLowerCase();
			return imageExtensions.includes(ext);
		}
	}

	onClose() {
		this.closed = true;
		const {contentEl} = this;
		contentEl.empty();
	}
}

export class Article {
	title: string;
	summary: string;
	tags: string[];
	content: string;
	/** What the note records about its published article, or null when it has not been published. */
	published: PublishedState | null;
}

export interface Extractor {
	extract(file: TFile): Promise<Article>;
}

export class ArticleExtractor implements Extractor {

	private app: App;
	protected frontMatterRegex = /---\s*[\s\S]*?\s*---/g;

	constructor(app: App) {
		this.app = app;
	}

	async extract(file: TFile): Promise<Article> {

		if (!file) {
			throw new Error("No file provided");
		}

		const response = new Article()
		const fileInfo: unknown = this.app.metadataCache.getFileCache(file)?.frontmatter;
		response.published = readPublishedState(fileInfo);

		if (fileInfo !== undefined) {
			response.title = stringProperty(fileInfo, "title") ?? file.basename;
			response.summary = stringProperty(fileInfo, "summary") ?? "";
			response.tags = stringListProperty(fileInfo, "tags");
		}
		response.content = (await this.app.vault.read(file)).replace(this.frontMatterRegex, "").trim();

		return response;
	}
}
