// Obsidian runs the plugin in a browser window. The tests run in Node, which has no `window`, so
// the code's `window.setTimeout` and `window.clearTimeout` use Node's own timers here.
const globals = globalThis as {window?: unknown};
globals.window ??= globalThis;
