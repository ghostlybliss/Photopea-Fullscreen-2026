// ==UserScript==
// @name         Photopea True Fullscreen
// @namespace    https://github.com/ghostlybliss
// @version      1.4.1
// @description  True fullscreen for Photopea. Removes the reserved space on the right in Chromium browsers, Firefox and Safari.
// @author       ghostlybliss
// @match        https://www.photopea.com/*
// @match        https://photopea.com/*
// @run-at       document-start
// @grant        none
// @sandbox      raw
// @inject-into  auto
// @noframes
// @license      MIT
// @downloadURL  https://update.greasyfork.org/scripts/567062/Photopea%20True%20Fullscreen.user.js
// @updateURL    https://update.greasyfork.org/scripts/567062/Photopea%20True%20Fullscreen.meta.js
// ==/UserScript==

(function () {
  'use strict';

  /*
    Everything inside main() runs in Photopea's own page context.
    It must stay self-contained: it is also injected as text (see the bottom).
  */
  function main() {
    // Never install twice in the same page.
    if (window.__ptf) return;
    window.__ptf = '1.4.1';

    /* ============================================================
       WIDTH SPOOF

       Photopea lays its workspace out as (innerWidth - gutter).
       Reporting (real width + gutter) makes the workspace fill
       the window exactly.
       ============================================================ */

    // Gutter widths Photopea uses: none, small screens, normal screens.
    const GUTTERS = [0, 180, 320];

    // The browser's own innerWidth getter always knows the real width.
    const native = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    const nativeGet = native && native.get;

    function realWidth() {
      const width = nativeGet ? nativeGet.call(window) : 0;
      return width || document.documentElement.clientWidth;
    }

    // First guess, using the same screen-size rules as Photopea.
    // calibrate() corrects it once the workspace can be measured.
    function guessGutter() {
      const width = Math.max(realWidth() + 320, screen.width);
      const height = Math.max(window.innerHeight, screen.height);

      if (width < 750 || Math.min(width, height) < 500) return 0;
      return width < 1500 ? 180 : 320;
    }

    let gutter = null;

    function spoofedWidth() {
      return realWidth() + (gutter === null ? guessGutter() : gutter);
    }

    function installSpoof() {
      const current = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      if (current && current.get === spoofedWidth) return;

      Object.defineProperty(window, 'innerWidth', {
        get: spoofedWidth,
        // Photopea assigns innerWidth to undo spoofing. Ignore that.
        set() {},
        configurable: true,
        enumerable: true
      });
    }

    /* ============================================================
       "SOMETHING IS CHANGING OUR SOURCE CODE" WARNING

       Prevented at the source. Never remove Photopea's elements to
       hide it: that is what caused the blank screen in v1.4.0.
       ============================================================ */

    function preventWarning() {
      // Photopea saves its starting width here and compares it later.
      // Without a saved width, it skips the check.
      Object.defineProperty(window, '___osw', {
        get() { return undefined; },
        set() {},
        configurable: true
      });

      // Backup in case Photopea renames that variable: skip this one
      // message and pass every other notification through untouched.
      let show = window.alert;

      function filteredAlert(message) {
        if (String(message).startsWith('Something is changing our source code')) return;
        return show.apply(window, arguments);
      }

      Object.defineProperty(window, 'alert', {
        get() { return filteredAlert; },
        set(fn) { if (fn !== filteredAlert) show = fn; },
        configurable: true,
        enumerable: true
      });
    }

    /* ============================================================
       LAYOUT CHECK

       Compares the workspace with the real window and corrects the
       layout only when they do not match.
       ============================================================ */

    const MAX_ATTEMPTS = 6;

    let workspace = null;
    let attempts = 0;
    let lastWidth = 0;
    let queued = false;

    function relayout() {
      if (queued) return;
      queued = true;

      requestAnimationFrame(() => {
        queued = false;
        installSpoof();
        window.dispatchEvent(new Event('resize'));
      });
    }

    function calibrate() {
      if (!workspace || !workspace.offsetWidth) return;

      const real = realWidth();
      const actual = workspace.offsetWidth;

      if (real !== lastWidth) {
        lastWidth = real;
        attempts = 0;
      }

      if (Math.abs(actual - real) <= 1) {
        attempts = 0;
        return;
      }

      // Very narrow windows cannot fit the interface. Do not loop on them.
      if (attempts++ >= MAX_ATTEMPTS) return;

      const measured = window.innerWidth - actual;
      const match = GUTTERS.find(size => Math.abs(size - measured) <= 1);
      if (match !== undefined) gutter = match;

      relayout();
    }

    function recheck() {
      attempts = 0;
      installSpoof();
      calibrate();
    }

    function watchWorkspace() {
      const app = document.querySelector('body > .app');
      if (!app || !app.firstElementChild) return false;

      workspace = app.firstElementChild;

      // Photopea picks its gutter size once, at startup. Do the same.
      if (gutter === null) gutter = guessGutter();

      new ResizeObserver(calibrate).observe(workspace);
      return true;
    }

    function start() {
      if (watchWorkspace()) return;

      // The editor is created later, or after "Start using Photopea".
      const observer = new MutationObserver(() => {
        if (watchWorkspace()) observer.disconnect();
      });
      observer.observe(document.body, { childList: true });
    }

    installSpoof();
    preventWarning();

    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });

    // Covers browsers that ran this script after Photopea's first layout.
    window.addEventListener('load', relayout, { once: true });

    // Wait for Photopea's own resize handler, then check the result once.
    window.addEventListener('resize', () => requestAnimationFrame(calibrate));
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) recheck();
    });

    console.log('[ptf] Photopea True Fullscreen v1.4.1 active.');
  }

  /* ============================================================
     INJECTION

     Some userscript managers, mostly on Firefox and Safari, run
     scripts in an isolated world where changing innerWidth has no
     effect on the page. A <script> element always reaches the page.
     ============================================================ */

  function inject() {
    const script = document.createElement('script');
    script.textContent = '(' + main + ')();document.currentScript.dataset.ptf="1";';
    document.documentElement.appendChild(script);
    script.remove();

    // Injection was blocked: run directly instead.
    if (!script.dataset.ptf) main();
  }

  if (document.documentElement) {
    inject();
  } else {
    // Extremely early start: wait for <html>, before any page script runs.
    const observer = new MutationObserver(() => {
      if (!document.documentElement) return;
      observer.disconnect();
      inject();
    });
    observer.observe(document, { childList: true });
  }
})();
