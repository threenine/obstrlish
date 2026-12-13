import {describe, expect, it} from "vitest";
import {BANCWR_HELP, BANCWR_URL} from "../src/tabs/signerHelp";

describe("BANCWR_URL", () => {
	it("is Diogel's Bancwr page over https", () => {
		const url = new URL(BANCWR_URL);
		expect(url.protocol).toBe("https:");
		expect(url.hostname).toBe("diogel.io");
		expect(url.pathname).toBe("/bancwr");
	});
});

describe("BANCWR_HELP", () => {
	const sentence = `${BANCWR_HELP.before}${BANCWR_HELP.link}${BANCWR_HELP.after}`;

	it("reads as one sentence with Bancwr as the link", () => {
		expect(BANCWR_HELP.link).toBe("Bancwr");
		expect(sentence).toBe(
			"Want to run your own? Bancwr from Diogel is a self-hosted NIP-46 bunker: one key on your own server, used by the members you choose.",
		);
	});

	it("makes none of the claims Diogel has not approved for Bancwr", () => {
		// Diogel's voice guide: not until they ship.
		for (const unapproved of [/recover/i, /audit/i, /complian/i, /umbrel/i, /start9/i, /one-click/i]) {
			expect(sentence).not.toMatch(unapproved);
		}
	});
});
