// Stub for Node.js path module not available in the Chrome extension environment.
export const join = (...parts: string[]) => parts.join("/");
export const resolve = (...parts: string[]) => parts.join("/");
export default { join, resolve };
