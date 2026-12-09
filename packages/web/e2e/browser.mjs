// Launches the browser the e2e scripts drive: Playwright's bundled Chromium when installed, otherwise the installed
// Google Chrome (channel "chrome", headless, a throwaway profile; it never opens a person's own Chrome profile).
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { chromium } from "playwright";

export async function launchBrowser(opts = {}) {
  try {
    return await chromium.launch(opts);
  } catch (e) {
    if (!/Executable doesn't exist/.test(String(e?.message))) throw e;
    console.error("Playwright's bundled Chromium is not installed; using the installed Google Chrome (headless, throwaway profile).");
    return chromium.launch({ ...opts, channel: "chrome" });
  }
}
