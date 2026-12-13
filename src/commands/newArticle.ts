import {App, normalizePath, Notice, TFile} from "obsidian";
import {buildArticleTemplate, NEW_ARTICLE_BASENAME, nextArticleName} from "../services/articleTemplate";

/**
 * Creates a new article note from the built-in template and opens it. The note goes where Obsidian
 * puts new notes ("Default location for new notes"). An existing note is never overwritten.
 */
export async function createNewArticle(app: App): Promise<TFile | null> {
	try {
		const sourcePath = app.workspace.getActiveFile()?.path ?? "";
		const folder = app.fileManager.getNewFileParent(sourcePath, `${NEW_ARTICLE_BASENAME}.md`);
		const pathFor = (name: string) => normalizePath(folder.isRoot() ? `${name}.md` : `${folder.path}/${name}.md`);
		const name = nextArticleName((candidate) => app.vault.getAbstractFileByPath(pathFor(candidate)) !== null);

		// vault.create rejects when the path already exists, so nothing is ever overwritten.
		const file = await app.vault.create(pathFor(name), buildArticleTemplate());
		await app.workspace.getLeaf(false).openFile(file);
		return file;
	} catch (error) {
		console.error("Obstrlish: creating a new article failed", error);
		new Notice(`❌ Could not create a new article: ${error instanceof Error ? error.message : error}`);
		return null;
	}
}
