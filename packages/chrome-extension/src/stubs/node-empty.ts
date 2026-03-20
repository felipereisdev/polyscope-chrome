// Stub for Node.js modules not available in the Chrome extension environment.
// The SDK's resolveApiToken uses fs/promises and os, but the Chrome extension
// always provides an explicit API token, so these are never called at runtime.
export default {};
export const readFile = () => Promise.reject(new Error("Not available"));
export const homedir = () => "";
export const platform = () => "browser";
