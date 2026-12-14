// Runs after `npm run build`:
// 1. Ships the SDK's license next to the bundle (it's Apache-2.0).
// 2. Deletes node_modules. Chrome refuses to load an unpacked extension that
//    has any file or folder starting with "_", and the SDK has a _vendor folder.
import { copyFileSync, readFileSync, rmSync } from "node:fs";

const { version } = JSON.parse(readFileSync("node_modules/@anthropic-ai/sdk/package.json", "utf8"));
copyFileSync("node_modules/@anthropic-ai/sdk/LICENSE", "vendor/anthropic-sdk-LICENSE");
rmSync("node_modules", { recursive: true, force: true });
console.log(`vendor/anthropic.js has @anthropic-ai/sdk ${version}. node_modules removed so Chrome can load the folder.`);
