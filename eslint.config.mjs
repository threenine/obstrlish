import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

// Obsidian's recommended rules: the same checks the community directory review runs.
export default defineConfig([
	// Build output and the Node build and test configs are not plugin code.
	globalIgnores(["node_modules", "dist", "main.js", "esbuild.config.mjs", "vitest.config.mjs"]),
	...obsidianmd.configs.recommended,
	{
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["eslint.config.*"],
				},
			},
		},
	},
]);
