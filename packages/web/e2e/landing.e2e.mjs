// Run against a served Noren web build. Uses the actual MP4 and WebVTT track.
import assert from "node:assert/strict";
import { launchBrowser } from "./browser.mjs";

const url = process.env.NOREN_WEB || "http://localhost:5190/";
const browser = await launchBrowser();
try {
  for (const width of [375, 1440]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 375 ? 812 : 900 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const player = page.getByLabel("Watch a stock payment and a stock-backed credit line on a Base mainnet fork");
    await player.waitFor();
    const frame = await player.boundingBox();
    assert.ok(frame && frame.x >= 0 && frame.x + frame.width <= width + 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await player.evaluate((video) => video.paused), true);
    await player.evaluate(async (video) => {
      video.muted = true;
      await video.play();
      video.pause();
      video.textTracks[0].mode = "hidden";
      video.currentTime = 46;
    });
    await page.waitForFunction(() => {
      const video = document.querySelector(".lx-demo video");
      return video && video.duration > 60 && video.videoWidth > 0 && !video.seeking
        && video.currentTime >= 46 && video.textTracks[0]?.activeCues?.length > 0;
    });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px · video playback, seek to credit, English captions, no overflow`);
    await page.close();
  }
} finally {
  await browser.close();
}
