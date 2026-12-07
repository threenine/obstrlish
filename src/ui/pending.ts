import {Notice} from "obsidian";

/**
 * Shows a notice that stays up while `work` runs, for requests that wait on the user's remote
 * signer, then hides it whether `work` succeeds or fails.
 */
export async function withPendingNotice<T>(message: string, work: () => Promise<T>): Promise<T> {
	const notice = new Notice(message, 0);
	try {
		return await work();
	} finally {
		notice.hide();
	}
}
