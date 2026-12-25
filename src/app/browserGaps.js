import { SystemBars } from "@capacitor/core";
import { Share } from "@capacitor/share";

import { Phone } from "./phone";

/**
 * An Android app's web view leaves out a few things Chrome has. They are filled
 * in here from the phone's own versions, under the browser's names, so the
 * pages use them without knowing which one they are in.
 */
const define = (target, name, descriptor) => Object.defineProperty(target, name, { configurable: true, ...descriptor });

define(navigator, "share", {
  // Closing the share sheet is a choice, which the pages know as AbortError.
  value: ({ title, text, url }) =>
    Share.share({ title, text, url }).catch(() => {
      throw new DOMException("Not shared", "AbortError");
    }),
});

define(navigator, "wakeLock", {
  value: {
    request: async () => {
      await Phone.keepAwake({ on: true });
      return { release: () => Phone.keepAwake({ on: false }) };
    },
  },
});

let full = false;
const setFull = async (on) => {
  await (on ? SystemBars.hide() : SystemBars.show());
  full = on;
  document.dispatchEvent(new Event("fullscreenchange"));
};
define(document, "fullscreenEnabled", { value: true });
define(document, "fullscreenElement", { get: () => (full ? document.documentElement : null) });
define(document, "exitFullscreen", { value: () => setFull(false) });
define(Element.prototype, "requestFullscreen", { value: () => setFull(true) });
