// ==UserScript==
// @name         Photopea True Fullscreen
// @namespace    https://github.com/ghostlybliss
// @version      1.4.5
// @description  True fullscreen for Photopea. Removes the reserved space on the right in Chromium browsers, Firefox and Safari.
// @author       ghostlybliss
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTUiIGZpbGw9IiMyNjI2MjUiLz48cGF0aCBkPSJNMjQgMTFIMTF2MTNNMTEgMTFsMTIgMTJNNDAgMTFoMTN2MTNNNTMgMTFMNDEgMjNNMjQgNTNIMTFWNDBNMTEgNTNsMTItMTJNNDAgNTNoMTNWNDBNNTMgNTNMNDEgNDEiIGZpbGw9Im5vbmUiIHN0cm9rZT0iI2ZmZiIgc3Ryb2tlLXdpZHRoPSI1LjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPjwvc3ZnPg==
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
    // Only the editor needs this, not Learn, API, Tutorials and so on.
    if (!/^\/(index\.html)?$/.test(location.pathname)) return;

    // Never install twice in the same page.
    if (window.__ptf) return;
    window.__ptf = '1.4.5';

    /* ============================================================
       WIDTH SPOOF

       Photopea lays its workspace out as (innerWidth - gutter).
       Reporting (real width + gutter) makes the workspace fill
       the window exactly.
       ============================================================ */

    // Another extension may have locked a property. Skip it then, so the
    // rest of the script keeps working.
    function define(name, get, set) {
      try {
        Object.defineProperty(window, name, { get, set, configurable: true, enumerable: true });
      } catch (error) {
        console.warn('[ptf] Could not change ' + name + ':', error);
      }
    }

    // Never ask innerWidth for the real width. Ad blockers that use
    // uBlock's filter lists fake it too, sometimes before this script runs.
    function realWidth() {
      const root = document.documentElement;
      return (root && root.clientWidth) || screen.width;
    }

    // First guess, using the same screen-size rules as Photopea.
    // check() replaces it with the measured size.
    function guessGutter() {
      const width = Math.max(realWidth() + 320, screen.width);
      const height = Math.max(window.innerHeight, screen.height);

      if (width < 750 || Math.min(width, height) < 500) return 0;
      return width < 1500 ? 180 : 320;
    }

    let gutter = null;

    // While a dialog is dragged past the right edge, Photopea needs the real
    // width. Otherwise it lets go of the dialog where nobody can reach it.
    // This is for dialogs only: panels must keep using the full layout.
    let draggingDialog = false;
    let pastEdge = false;

    window.addEventListener('pointerdown', event => {
      draggingDialog = event.target instanceof Element && !!event.target.closest('.window');
    }, true);

    window.addEventListener('pointermove', event => {
      pastEdge = draggingDialog && event.clientX > realWidth();
    }, true);

    ['pointerup', 'pointercancel', 'resize'].forEach(type => window.addEventListener(type, () => {
      draggingDialog = pastEdge = false;
    }, true));

    function spoofedWidth() {
      if (pastEdge) return realWidth();
      return realWidth() + (gutter === null ? guessGutter() : gutter);
    }

    function installSpoof() {
      const current = Object.getOwnPropertyDescriptor(window, 'innerWidth');
      if (current && current.get === spoofedWidth) return;

      // Photopea assigns innerWidth to undo spoofing. Ignore that.
      define('innerWidth', spoofedWidth, () => {});
    }

    /* ============================================================
       "SOMETHING IS CHANGING OUR SOURCE CODE" WARNING

       Prevented at the source. Never remove Photopea's elements to
       hide it: that is what caused the blank screen in v1.4.0.
       ============================================================ */

    function preventWarning() {
      // Photopea saves its starting width here and compares it later.
      // Without a saved width, it skips the check.
      define('___osw', () => undefined, () => {});

      // Backup in case Photopea renames that variable: skip this one
      // message and pass every other notification through untouched.
      const filters = new WeakSet();
      let current;

      // Every new function gets its own filter, so scripts that wrap the
      // previous alert never call themselves. A filter that is put back is
      // reused, so swapping alert back and forth does not pile them up.
      function setAlert(show) {
        if (filters.has(show)) {
          current = show;
          return;
        }

        current = function (message) {
          if (String(message).startsWith('Something is changing our source code')) return;
          return show.apply(window, arguments);
        };
        filters.add(current);
      }

      setAlert(window.alert);
      define('alert', () => current, setAlert);
    }

    /* ============================================================
       LAYOUT CHECK

       Compares the workspace with the real window whenever either
       one changes, and corrects the layout until they match. This
       does not depend on which script or extension ran first.
       ============================================================ */

    const MAX_GUTTER = 500;
    const MAX_RETRIES = 20;

    let workspace = null;
    let iconReady = false;
    let queued = false;
    let correcting = false;
    let retryTimer = 0;
    let retries = 0;

    // Photopea writes its width into the workspace's own elements. Checking
    // right after that fixes a wrong width before it is ever painted.
    const widthWrites = new MutationObserver(check);

    function isFullWidth() {
      return Math.abs(workspace.offsetWidth - realWidth()) <= 1;
    }

    // Photopea lays itself out during the resize event, so its gutter
    // can be measured right after it. The second pass then fits.
    function correctLayout() {
      correcting = true;
      for (let pass = 0; pass < 2 && !isFullWidth(); pass++) {
        window.dispatchEvent(new Event('resize'));
        const measured = window.innerWidth - workspace.offsetWidth;
        if (measured >= 0 && measured <= MAX_GUTTER) gutter = measured;
      }
      correcting = false;
      widthWrites.takeRecords(); // Skip the writes caused by this correction.
    }

    function check() {
      if (!workspace || !workspace.offsetWidth) return;

      installSpoof();
      if (!iconReady) iconReady = tryGitHubIcon();
      correctLayout();

      if (isFullWidth() && iconReady) {
        retries = 0;
        return;
      }

      // Photopea may still be starting. Try again soon, then less often.
      if (retryTimer || retries >= MAX_RETRIES) return;
      retryTimer = setTimeout(() => {
        retryTimer = 0;
        check();
      }, Math.min(1000, 50 * 2 ** retries++));
    }

    function queueCheck() {
      if (queued || correcting) return;
      queued = true;

      requestAnimationFrame(() => {
        queued = false;
        check();
      });
    }

    /* ============================================================
       SOFT START

       Photopea's page turns white between loading its styles and
       starting the editor. Keep it dark, then fade the editor in.
       ============================================================ */

    const START_COLOR = '#111418'; // The color Photopea's page starts with.
    const MAX_HOLD = 800;
    const startStyle = document.createElement('style');

    function keepDark() {
      // Photopea's styles already use --base before its code sets it.
      // The real theme color replaces this one as soon as it is set.
      startStyle.textContent = ':root { --base: ' + START_COLOR + '; color-scheme: dark; } ' +
        ':root:not(:has(body)) { background: ' + START_COLOR + '; }';
      document.documentElement.appendChild(startStyle);

      // Reading a size makes the browser draw now, instead of waiting
      // for the rest of the page with its own blank background.
      void document.documentElement.offsetWidth;
    }

    // Covers the unfinished editor, then fades out in one go. It never
    // blocks clicks, and removes itself completely afterwards.
    function fadeIn() {
      startStyle.textContent += 'html::after { content: ""; position: fixed; inset: 0; z-index: 2147483647; ' +
        'pointer-events: none; background: ' + START_COLOR + '; }';

      function fade() {
        ready.disconnect();
        clearTimeout(limit);
        startStyle.textContent += 'html::after { animation: ptf-fade .22s ease-out forwards; } ' +
          '@keyframes ptf-fade { to { opacity: 0; } } ' +
          '@media (prefers-reduced-motion: reduce) { html::after { display: none; } }';
        document.addEventListener('animationend', event => {
          if (event.animationName === 'ptf-fade') startStyle.remove();
        });
        setTimeout(() => startStyle.remove(), 2000);
      }

      // Photopea shows a "Loading" panel until the editor is ready.
      const ready = new MutationObserver(() => {
        if (!workspace.querySelector('.alertpanel')) fade();
      });
      ready.observe(workspace, { childList: true, subtree: true });
      const limit = setTimeout(fade, MAX_HOLD);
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
      :hover > .ptf-icon { animation: ptf-flicker 5s linear infinite; }
      @keyframes ptf-drift {
        0% { opacity: 0; transform: none; }
        35% { opacity: .7; }
        100% { opacity: 0; transform: translate(calc(var(--way, 1) * 6px), -1px) scale(1.05); }
      }
      @keyframes ptf-flicker {
        0%, 5%, 18%, 62%, 74%, 100% { opacity: 1; }
        7% { opacity: .35; }
        10% { opacity: .85; }
        12% { opacity: .5; }
        66% { opacity: .45; }
      }
      @media (prefers-reduced-motion: reduce) { .ptf-icon, .ptf-icon path { animation: none !important; } .ptf-icon g path { opacity: 0; } }
    `;

    function addGitHubIcon() {
      const menu = workspace.querySelector('.topbar');
      const row = menu && [...workspace.querySelectorAll('div')].find(div =>
        div.style.float === 'right' && div.parentElement.contains(menu));
      if (!row) return false;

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

      function place() {
        if (button.parentNode !== row) {
          const firstIcon = [...row.children].find(item => item.querySelector('svg'));
          if (!firstIcon) return;
          row.insertBefore(button, firstIcon);
        }

        // Hide the icon when it would run into the menu on the left.
        const last = menu.lastElementChild;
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
      return true;
    }

    // The icon is optional. It must never break the fullscreen layout.
    function tryGitHubIcon() {
      try {
        return addGitHubIcon();
      } catch (error) {
        console.warn('[ptf] GitHub icon skipped:', error);
        return true;
      }
    }

    function watchWorkspace() {
      const app = document.querySelector('body > .app');
      if (!app || !app.firstElementChild) return false;

      workspace = app.firstElementChild;

      // Photopea's empty ad column now sits outside the window. Clip it, or
      // dragging a panel can scroll the page sideways and cut off the tools.
      app.style.overflowX = 'clip';

      // Photopea picks its gutter size once, at startup. Do the same.
      if (gutter === null) gutter = guessGutter();

      for (const child of workspace.children) {
        widthWrites.observe(child, { attributes: true, attributeFilter: ['style'] });
      }

      // Catches every other change of the workspace or the window.
      const sizes = new ResizeObserver(queueCheck);
      sizes.observe(workspace);
      sizes.observe(document.documentElement);

      check();
      return true;
    }

    function start() {
      if (watchWorkspace()) return;

      // The editor is created later, or after "Start using Photopea".
      // It can even appear before the page has finished parsing.
      const observer = new MutationObserver(() => {
        if (!watchWorkspace()) return;
        observer.disconnect();
        fadeIn();
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    installSpoof();
    preventWarning();
    if (!document.querySelector('body > .app')) keepDark();

    ['load', 'pageshow', 'resize', 'focus'].forEach(type => window.addEventListener(type, queueCheck));
    document.addEventListener('visibilitychange', queueCheck);

    start();

    console.log('[ptf] Photopea True Fullscreen v1.4.5 active.');
  }

  /* ============================================================
     INJECTION

     Some userscript managers, mostly on Firefox and Safari, run
     scripts in an isolated world where changing innerWidth has no
     effect on the page. A <script> element always reaches the page.
     ============================================================ */

  function inject() {
    const script = document.createElement('script');
    try {
      script.textContent = '(' + main + ')();document.currentScript.dataset.ptf="1";';
      document.documentElement.appendChild(script);
      script.remove();
    } catch (error) {
      // The page does not allow added scripts.
    }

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
