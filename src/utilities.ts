export const DEFAULT_EXPLICIT_RELAY_URLS = [
	'wss://relay.geekiam.services',
	'wss://relay.damus.io',
	'wss://relay.primal.net',
	'wss://relay.nostr.band',
	'wss://nos.lol'
];
export const NOSTR_TITLE_TAG = "title";
export const NOSTR_SUMMARY_TAG = "summary";
export const NOSTR_D_TAG = "d";
export const NOSTR_PUBLISHED_AT_TAG = "published_at";
export const NOSTR_TAGS_TAG = "t";
export const NOSTR_IMAGE_TAG = "image";

export function validateURL(url: string): boolean {
	try {
		new URL(url);
		return true;
	} catch (error) {
		console.log(error);
		return false;
	}
}



