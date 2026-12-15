// The only file that is bundled: it exposes the official Anthropic SDK to the
// service worker as the global AnthropicSDK. Run `npm run build` after
// changing the SDK version. Everything else in the extension is plain JS.
export { default as Anthropic } from "@anthropic-ai/sdk";
