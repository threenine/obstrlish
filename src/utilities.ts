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



