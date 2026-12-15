import {requestUrl, TFile} from "obsidian";
import NostrArticlePublishPlugin from "../../main";
import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import {blossomAuthorizationHeader, buildBlossomUploadAuth} from "./signer/events";
import {blossomUrlProblem} from "./blossom";

export default class ImageUploadService {
	private plugin: NostrArticlePublishPlugin;

	constructor(plugin: NostrArticlePublishPlugin) {
		this.plugin = plugin;
	}

	async uploadImage(imageFile: TFile): Promise<string> {
		const imageBinary = await this.plugin.app.vault.readBinary(imageFile);
		return await this.uploadBinary(imageBinary, imageFile.name);
	}

	async uploadBinary(binary: ArrayBuffer, fileName: string): Promise<string> {
		// Trimmed: an earlier version could save the address with spaces around it.
		const blossomURL = (this.plugin.configuration.blossomServerURL ?? "").trim();
		if (!blossomURL) {
			throw new Error("Blossom server URL is not configured.");
		}
		// Checked before anything is signed. This also stops a plain http address saved by an
		// earlier version, which would send the upload and its authorisation in the clear.
		const problem = blossomUrlProblem(blossomURL);
		if (problem) {
			throw new Error(`${problem} Change it in the Nostrlish settings.`);
		}

		const hash = bytesToHex(sha256(new Uint8Array(binary)));
		const contentType = this.getContentType(fileName);
		const uploadUrl = `${blossomURL.replace(/\/$/, "")}/upload`;

		const authTemplate = buildBlossomUploadAuth(hash, Math.floor(Date.now() / 1000), fileName);
		const signedEvent = await this.plugin.signerManager.requireSigner().signEvent(authTemplate);
		const authHeader = blossomAuthorizationHeader(signedEvent);

		try {
			const response = await requestUrl({
				url: uploadUrl,
				method: "PUT",
				headers: {
					"Authorization": authHeader,
					"Content-Type": contentType,
					"X-SHA-256": hash,
				},
				body: binary
			});

			if (response.status === 200 || response.status === 201) {
				// A Blossom server answers with a blob descriptor whose `url` is the address.
				let body: unknown;
				try {
					body = response.json as unknown;
				} catch {
					// Not JSON: fall back to the Location header or the hash below.
				}
				const url = blobDescriptorUrl(body);
				if (url) {
					return url;
				}
				// Fallback to Location header if present
				if (response.headers.location) {
					return response.headers.location;
				}
				// Or construct it if we have the hash and server URL
				return `${blossomURL.replace(/\/$/, "")}/${hash}`;
			} else {
				throw new Error(`Upload failed with status ${response.status}`);
			}
		} catch (error) {
			console.error("Blossom upload error:", error);
			throw new Error(`Failed to upload image: ${error instanceof Error ? error.message : String(error)}`, {cause: error});
		}
	}

	private getContentType(filename: string): string {
		const extension = filename.split('.').pop()?.toLowerCase();
		switch (extension) {
			case 'jpg':
			case 'jpeg':
				return 'image/jpeg';
			case 'png':
				return 'image/png';
			case 'gif':
				return 'image/gif';
			case 'webp':
				return 'image/webp';
			case 'svg':
				return 'image/svg+xml';
			default:
				return 'application/octet-stream';
		}
	}
}

/** The `url` from a Blossom blob descriptor (BUD-02), or undefined when the body has none. */
export function blobDescriptorUrl(body: unknown): string | undefined {
	if (typeof body !== "object" || body === null || !("url" in body)) return undefined;
	const url = body.url;
	return typeof url === "string" && url.length > 0 ? url : undefined;
}
