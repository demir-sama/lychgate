// Registers one message listener and nothing else (R5.1, R5.7).
import { createMessageHandler } from "./lib/scan.js";

chrome.runtime.onMessage.addListener(
  createMessageHandler({ chrome, fetch: (...args) => fetch(...args), now: () => Date.now() }),
);
