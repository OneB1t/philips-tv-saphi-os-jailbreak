/* Custom Home for flat-bridge firmware (TPM196E), shown over the stock page.

   Here the native bridge is an <object id="id_tvapi_object"> inside the page.
   session.js replaces the document, which removes that element. The browser
   destroys a plug-in with its element, so native calls such as closing Home stop
   working. This
   runtime leaves the stock document running and draws the custom Home in an
   iframe above it, so removing the iframe always returns to Philips Home.

   Ways back to the stock Home, in case something still goes wrong:
     - the UI does not start within 5 s, or Home does not close when asked;
     - Home pressed three times within 3 s;
     - two unfinished starts in a row: the next start stays on stock Home. */
(function () {
    var DASH = '/3rd/html5/php/dash/index.html', HOME = 462, DIAG = 'compact-home.diag.v1';
    var config = window.__nativeHomeConfig, root = document.documentElement;
    var frame = null, view = null, guard = null, startTimer = null, closeTimer = null;
    var clear = null, disposed = false, closed = true, lastHome = -1e9, presses = [], images = [], stockAds = {};

    // Not Date: after a power cut the TV starts in 2015 and jumps to the real time
    // once it is online, which would expire every limit below at once.
    function now() { return performance.now(); }
    function report(data) {
        if (!config.base || images.length >= 8) return;
        var image = new Image();
        images.push(image);
        image.onload = image.onerror = function () {
            image.onload = image.onerror = null; images.splice(images.indexOf(image), 1);
        };
        image.src = config.base + '/event?data=' + encodeURIComponent(JSON.stringify(data));
    }
    function record(change) {
        try {
            var data = JSON.parse(localStorage.getItem(DIAG) || '{}');
            change(data); localStorage.setItem(DIAG, JSON.stringify(data));
            return data;
        } catch (e) { return {}; }
    }
    function enabled() {
        try { return localStorage.getItem('compact-home.enabled.v1') === '1'; } catch (e) { return true; }
    }
    if (location.protocol !== 'file:' || location.pathname !== DASH || typeof getTvJspService !== 'function' || !getTvJspService()) {
        report({event: 'wrong-context', path: location.pathname}); return;
    }
    if (window.NativeHome) window.NativeHome.restore(false);
    var unfinished = record(function () {}).unfinished || 0;
    if (unfinished >= 2) {
        record(function (d) { d.disabled = 'unfinished starts'; });
        report({event: 'full-disabled', unfinished: unfinished}); return;
    }
    record(function (d) { d.unfinished = unfinished + 1; d.mode = 'full'; });

    function hideAd() {
        try { var s = getTvJspService(); (s.tvServices || s).advMsg('smallAdv', 'HIDE_WIN '); } catch (e) {}
    }
    function syncGuard() {
        if (disposed || document.hidden) { clearInterval(guard); guard = null; return; }
        if (guard === null) guard = setInterval(function () {
            // A restore from another page clears the flag; step aside at once.
            if (enabled()) hideAd(); else restore(false);
        }, 1000);
    }
    function focus() {
        if (disposed || document.hidden || !view) return;
        view.focus();
        var active = view.document.activeElement;
        if (!active || active.tagName !== 'BUTTON') {
            var first = view.document.querySelector('#apps button'); if (first) first.focus();
        }
    }
    function fit() { frame.style.transform = 'scale(' + (window.innerWidth / 1920) + ')'; }
    function stop(event) { event.preventDefault(); event.stopImmediatePropagation(); }

    // Called before every action that should close Home.
    function leaving() {
        closed = false;
        clearTimeout(closeTimer);
        closeTimer = setTimeout(function () {
            // iHSHideDeinit() clears g_iHShowInited when the stock page is told
            // that Home closed; the page may also simply become hidden.
            if (!closed && !document.hidden && window.g_iHShowInited !== false) release('close-failed');
        }, 2500);
    }
    function homeKey(event) {
        stop(event);
        // This TV sends no keyup for Home, so tell presses apart by time only.
        if (event.type === 'keyup') return;
        var time = now(), again = event.repeat || time - lastHome < 150;
        lastHome = time;
        if (again) return;
        presses = presses.filter(function (at) { return time - at < 3000; });
        presses.push(time);
        if (presses.length >= 3) { release('home-pressed-3-times'); return; }
        leaving();
        hideAd();
        // Same call the stock Home makes for its Home and Back keys.
        try { mtvuiUtil.gotoSysPage('sys_index'); } catch (e) { release('close-error: ' + e); }
    }
    // Keys the custom Home handles itself: Back, OK, the arrows and blue (remove a tile).
    var OWN = [8, 27, 461, 13, 14, 37, 38, 39, 40, 406];
    // The Source key. With Home open it arrives as a key; otherwise the TV shows
    // Home with a "launchUrl ...?action=source" message for the stock page.
    var SOURCE = [426, 467], shownAt = document.hidden ? -1e9 : now(), lastSource = -1e9;
    function sources(fromKey) {
        var time = now(), opening = !fromKey && (document.hidden || time - shownAt < 2000);
        if (time - lastSource < 400 || !view || !view.HomeApp || !view.HomeApp.sources) return;
        lastSource = time;
        view.HomeApp.sources(opening);
    }
    function message(event) {
        try {
            var data = JSON.parse(event.data);
            if (data.msgType === 'launchUrl' && /[?&]action=source(&|$)/.test(data.value)) sources(false);
        } catch (e) {}
    }
    // Sent by the TV, not the remote: a dialog request (478, repeated every two
    // seconds without a signal) and a window signal (806). The stock Home ignores
    // both; acting on them would close Home. Search and quick settings would only
    // open something on the covered stock page.
    function ignored(code) {
        var keys = window.KeyEvent || {};
        return code === 478 || code === 806 || code === keys.DOM_VK_SEARCH || code === keys.DOM_VK_GQUICKSETTINGS;
    }
    function frameKey(event) {
        var code = event.which || event.keyCode;
        if (ignored(code)) { stop(event); return; }
        // The stock page closes Home after 120 idle seconds. Keep that OLED
        // protection, but count from the last key press.
        window.g_iHS_freeze_counter = 0;
        if (code === HOME) homeKey(event);
        else if (SOURCE.indexOf(code) >= 0) { stop(event); if (event.type === 'keydown' && !event.repeat) sources(true); }
        else if (OWN.indexOf(code) < 0) {
            // Volume, channel list and the rest: exactly the stock behaviour.
            stop(event);
            var stock = event.type === 'keyup' ? window.key_handle_keyup : window.key_handle_keydown;
            if (typeof stock === 'function') try { stock(event); } catch (e) { report({event: 'error', message: String(e)}); }
        }
    }
    // Keys that reach the stock page (focus moved there) belong to the custom Home.
    function strayKey(event) {
        if (document.hidden || !view) return;
        var code = event.which || event.keyCode;
        stop(event);
        focus();
        var copy = view.document.createEvent('Event');
        copy.initEvent(event.type, true, true);
        Object.defineProperty(copy, 'keyCode', {value: code});
        Object.defineProperty(copy, 'which', {value: code});
        Object.defineProperty(copy, 'repeat', {value: !!event.repeat});
        (view.document.activeElement || view.document).dispatchEvent(copy);
    }
    function visibility() {
        syncGuard();
        if (document.hidden) { closed = true; clearTimeout(closeTimer); presses = []; return; }
        shownAt = now(); hideAd(); fit(); setTimeout(focus, 100);
    }
    function restore() {
        if (disposed) return;
        disposed = true;
        clearInterval(guard); clearTimeout(startTimer); clearTimeout(closeTimer);
        window.removeEventListener('keydown', strayKey, true);
        window.removeEventListener('keyup', strayKey, true);
        window.removeEventListener('OnUrlChange', message);
        window.removeEventListener('focus', focus);
        window.removeEventListener('resize', fit);
        document.removeEventListener('visibilitychange', visibility);
        Object.keys(stockAds).forEach(function (name) { window[name] = stockAds[name]; });
        try { if (view && view.HomeApp) view.HomeApp.destroy(); } catch (e) {}
        if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
        if (clear && clear.parentNode) clear.parentNode.removeChild(clear);
        frame = view = clear = null;
        delete window.NativeHome;
        window.focus();
    }
    function release(reason) {
        if (disposed) return;
        record(function (d) { d.released = reason; d.releasedAt = Date.now(); if (reason.indexOf('start') !== 0) d.unfinished = 0; });
        restore();
        report({event: 'released', reason: reason});
    }

    ['open_small_Ads_window', 'show_small_Ads_window'].forEach(function (name) {
        if (typeof window[name] !== 'function') return;
        stockAds[name] = window[name]; window[name] = function () {};
    });
    window.NativeHome = {report: report, restore: restore, leaving: leaving, release: release};
    try {
        frame = document.createElement('iframe');
        frame.id = 'compact-home-frame';
        frame.setAttribute('style', 'position:fixed;top:0;left:0;width:1920px;height:1080px;border:0;margin:0;' +
            'z-index:2147483647;visibility:visible;background:transparent;transform-origin:0 0');
        fit();
        // The browser window is see-through over the TV picture. Hide the stock page
        // so the picture shows behind Home. Opacity keeps the native <object> alive.
        clear = document.createElement('style');
        clear.textContent = 'html,body{background:transparent!important}body{opacity:0!important}';
        document.head.appendChild(clear);
        // Outside <body>, which the stock scripts rebuild.
        root.appendChild(frame);
        view = frame.contentWindow;
        view.document.open(); view.document.write(config.html.replace('<html ', '<html class="clear" ')); view.document.close();
        view.addEventListener('keydown', frameKey, true);
        view.addEventListener('keyup', frameKey, true);
    } catch (e) { release('start-error: ' + e); return; }
    window.addEventListener('keydown', strayKey, true);
    window.addEventListener('keyup', strayKey, true);
    window.addEventListener('OnUrlChange', message);
    window.addEventListener('focus', focus);
    window.addEventListener('resize', fit);
    document.addEventListener('visibilitychange', visibility);
    hideAd(); syncGuard();

    var started = now();
    (function ready() {
        if (disposed) return;
        if (view.HomeApp && view.HomeTV && view.HomeTV.live) {
            focus();
            record(function (d) { d.unfinished = 0; d.runs = (d.runs || 0) + 1; d.runAt = Date.now(); delete d.released; });
            report({event: 'ready', mode: 'full', native: true, path: location.pathname});
        } else if (now() - started > 5000) release('start-timeout');
        else startTimer = setTimeout(ready, 250);
    }());
}());
