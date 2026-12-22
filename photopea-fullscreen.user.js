// ==UserScript==
// @name         Photopea True Fullscreen
// @namespace    https://github.com/ghostlybliss
// @version      1.4.2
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
    window.__ptf = '1.4.2';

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

    /* ============================================================
       GITHUB ICON

       Sits between "API" and Reddit in Photopea's top bar, and
       reuses Photopea's own button and icon styles.
       ============================================================ */

    const GITHUB_URL = 'https://github.com/ghostlybliss';
    const ICON_SPACE = 34;
    const GITHUB_ICON = 'M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943';

    // On hover, mist gathers behind the icon and two faint copies drift
    // off it and fade. Everything stays inside the button. Photopea
    // inverts its icons, so black shows as light and white as dark.
    const GHOST_CSS = `
      .ptf-icon { overflow: visible; }
      .ptf-icon g { opacity: 0; transition: opacity .7s; }
      .ptf-icon g path { transform-box: fill-box; transform-origin: center; animation: ptf-drift 3s linear infinite paused; }
      .ptf-icon g path + path { --way: -1; animation-delay: -1.5s; }
      :hover > .ptf-icon g { opacity: 1; }
      :hover > .ptf-icon g path { animation-play-state: running; }
      :hover > .ptf-icon { animation: ptf-flicker 3.2s step-end infinite; }
      @keyframes ptf-drift {
        0% { opacity: 0; transform: none; }
        35% { opacity: .7; }
        100% { opacity: 0; transform: translate(calc(var(--way, 1) * 6px), -1px) scale(1.05); }
      }
      @keyframes ptf-flicker {
        0%, 6%, 11%, 57%, 63% { opacity: 1; }
        4%, 61% { opacity: .3; }
        9%, 55% { opacity: .08; }
      }
      @media (prefers-reduced-motion: reduce) { .ptf-icon, .ptf-icon path { animation: none !important; } .ptf-icon g path { opacity: 0; } }
    `;

    function addGitHubIcon() {
      const row = [...workspace.querySelectorAll('div')].find(div => div.style.float === 'right');
      if (!row) return;

      const button = document.createElement('button');
      button.className = 'fitem';
      button.setAttribute('aria-label', 'ghostlybliss on GitHub');
      button.style.cssText = 'margin-left:4px;cursor:pointer;';
      const path = '<path d="' + GITHUB_ICON + '"/>';
      button.innerHTML =
        '<style>' + GHOST_CSS + '</style>' +
        '<svg class="gsicon ptf-icon" width="20" height="20" viewBox="0 0 24 24">' +
        '<radialGradient id="ptf-mist"><stop stop-opacity=".5"/><stop offset="1" stop-opacity="0"/></radialGradient>' +
        '<g><circle cx="12" cy="12" r="17" fill="url(#ptf-mist)"/>' + path + path +
        '<circle cx="12" cy="12" r="11" fill="#fff" opacity=".9"/></g>' + path + '</svg>';
      button.addEventListener('click', () => window.open(GITHUB_URL, '_blank', 'noopener'));

      const menu = workspace.querySelector('.topbar');

      function place() {
        if (button.parentNode !== row) {
          const firstIcon = [...row.children].find(item => item.querySelector('svg'));
          if (!firstIcon) return;
          row.insertBefore(button, firstIcon);
        }

        // Hide the icon when it would run into the menu on the left.
        const last = menu && menu.lastElementChild;
        const space = button.offsetWidth ? 0 : ICON_SPACE;
        const start = row.getBoundingClientRect().left - space;
        const fits = !last || last.getBoundingClientRect().right <= start;
        button.style.display = fits ? '' : 'none';
      }

      // Photopea rebuilds this row when the language changes.
      new MutationObserver(place).observe(row, { childList: true });

      // Measure again when the window or the row changes size.
      const sizes = new ResizeObserver(() => requestAnimationFrame(place));
      sizes.observe(workspace);
      sizes.observe(row);
      place();
    }

    function watchWorkspace() {
      const app = document.querySelector('body > .app');
      if (!app || !app.firstElementChild) return false;

      workspace = app.firstElementChild;

      // Photopea picks its gutter size once, at startup. Do the same.
      if (gutter === null) gutter = guessGutter();

      new ResizeObserver(calibrate).observe(workspace);

      // The icon is optional. It must never break the fullscreen layout.
      try {
        addGitHubIcon();
      } catch (error) {
        console.warn('[ptf] GitHub icon skipped:', error);
      }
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

    console.log('[ptf] Photopea True Fullscreen v1.4.2 active.');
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
