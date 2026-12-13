import {describe, expect, it, vi} from "vitest";

const notices: string[] = [];

// Obsidian ships types only, so the command is run against a small fake of the parts it uses.
vi.mock("obsidian", () => ({
	normalizePath: (path: string) => path.replace(/\/+/g, "/").replace(/^\/|\/$/g, ""),
	Notice: class {
		constructor(message: string) {
			notices.push(message);
		}
	},
}));

import type {App} from "obsidian";
import {createNewArticle} from "../src/commands/newArticle";
import {buildArticleTemplate} from "../src/services/articleTemplate";

interface FakeVault {
	app: App;
	files: Map<string, string>;
	opened: string[];
	parentRequests: { sourcePath: string; newFilePath?: string }[];
}

/** A vault that keeps notes in memory and puts new notes in `folderPath` ("" is the vault root). */
function fakeVault(folderPath: string, activeFile: string | null = null): FakeVault {
	const files = new Map<string, string>();
	const opened: string[] = [];
	const parentRequests: FakeVault["parentRequests"] = [];
	const app = {
		workspace: {
			getActiveFile: () => (activeFile ? {path: activeFile} : null),
			getLeaf: () => ({
				openFile: async (file: { path: string }) => {
					opened.push(file.path);
				},
			}),
		},
		fileManager: {
			getNewFileParent: (sourcePath: string, newFilePath?: string) => {
				parentRequests.push({sourcePath, newFilePath});
				return {path: folderPath === "" ? "/" : folderPath, isRoot: () => folderPath === ""};
			},
		},
		vault: {
			getAbstractFileByPath: (path: string) => (files.has(path) ? {path} : null),
			create: async (path: string, data: string) => {
				if (files.has(path)) throw new Error("File already exists.");
				files.set(path, data);
				return {path};
			},
		},
	} as unknown as App;
	return {app, files, opened, parentRequests};
}

describe("createNewArticle", () => {
	it("creates a note from the template and opens it", async () => {
		const vault = fakeVault("");
		const file = await createNewArticle(vault.app);

		expect(file?.path).toBe("Untitled article.md");
		expect(vault.files.get("Untitled article.md")).toBe(buildArticleTemplate());
		expect(vault.files.get("Untitled article.md")).toContain("title:\nsummary:\ntags: []");
		expect(vault.opened).toEqual(["Untitled article.md"]);
	});

	it("creates a second note when run twice, and leaves the first untouched", async () => {
		const vault = fakeVault("");
		await createNewArticle(vault.app);
		vault.files.set("Untitled article.md", "my draft");
		await createNewArticle(vault.app);

		expect([...vault.files.keys()]).toEqual(["Untitled article.md", "Untitled article 1.md"]);
		expect(vault.files.get("Untitled article.md")).toBe("my draft");
		expect(vault.opened).toEqual(["Untitled article.md", "Untitled article 1.md"]);
	});

	it("puts the note in the folder Obsidian chooses for new notes", async () => {
		const vault = fakeVault("Drafts/Nostr", "Notes/current.md");
		const file = await createNewArticle(vault.app);

		expect(file?.path).toBe("Drafts/Nostr/Untitled article.md");
		expect(vault.parentRequests).toEqual([{sourcePath: "Notes/current.md", newFilePath: "Untitled article.md"}]);
	});

	it("asks with an empty source path when no note is open", async () => {
		const vault = fakeVault("");
		await createNewArticle(vault.app);
		expect(vault.parentRequests[0].sourcePath).toBe("");
	});

	it("numbers the note per folder", async () => {
		const vault = fakeVault("Drafts");
		vault.files.set("Untitled article.md", "in the root");
		const file = await createNewArticle(vault.app);
		expect(file?.path).toBe("Drafts/Untitled article.md");
	});

	it("does not overwrite a note that appears under the chosen name, and tells the writer", async () => {
		const vault = fakeVault("");
		// The name looks free, but the file exists by the time it is created.
		(vault.app.vault as unknown as { getAbstractFileByPath: () => null }).getAbstractFileByPath = () => null;
		vault.files.set("Untitled article.md", "someone else's note");
		notices.length = 0;
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});

		const file = await createNewArticle(vault.app);

		expect(file).toBeNull();
		expect(vault.files.get("Untitled article.md")).toBe("someone else's note");
		expect(vault.opened).toEqual([]);
		expect(notices).toEqual([expect.stringContaining("Could not create a new article")]);
		errors.mockRestore();
	});

	it("needs nothing but the vault: no signer, settings or other plugin", async () => {
		// The fake app has no plugin, signer or Templates plugin at all.
		const vault = fakeVault("");
		await expect(createNewArticle(vault.app)).resolves.not.toBeNull();
	});
});
