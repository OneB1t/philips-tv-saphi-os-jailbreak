/* Minimal, reversible boot hook: suppress EVERY SAPHI home-screen advert.
   Unlike the full custom Home, this does NOT replace the UI or capture remote
   keys for navigation. The stock home stays fully functional and controllable;
   only Philips' native advertisement windows are suppressed.

   Two ads exist on this firmware:
     1. the boot promotion (the "smallAdv" native window that pops shortly
        after the dashboard renders), and
     2. the promotion that re-opens whenever you return to the dashboard with
        the Home/Menu key.
   The original build only killed (1), and only for the first 60s, so (2) came
   back. This version keeps a permanent, lightweight guard, re-hides the instant
   the dash regains focus or any key is pressed, and additionally tells the
   advert process that Home is closed. */
(function () {
    var config = window.__nativeHomeConfig || {};
    var mode = config.keylog ? 'keylog' : 'adhide', images = window.__nhAdReports = [];
    // After a cold boot the network may come up later than the dashboard, so
    // retry for about two minutes, then give up quietly.
    function report(data, retries) {
        if (!config.base) return;
        try {
            var i = new Image(); images.push(i);
            function done() { i.onload = i.onerror = null; images.splice(images.indexOf(i), 1); }
            i.onload = done;
            i.onerror = function () { done(); if (retries > 0) setTimeout(function () { report(data, retries - 1); }, 5000); };
            i.src = config.base + '/event?data=' + encodeURIComponent(JSON.stringify(data));
        } catch (e) {}
    }
    function enabled() {
        try { return localStorage.getItem('compact-home.enabled.v1') === '1'; } catch (e) { return true; }
    }
    if (location.protocol !== 'file:' || location.pathname !== '/3rd/html5/php/dash/index.html') {
        report({event: 'wrong-context', path: location.pathname});
        return;
    }
    function service() { return (typeof getTvJspService === 'function') ? getTvJspService() : null; }

    // Native advert windows seen on SAPHI. 'smallAdv' is confirmed on TPM196E;
    // the others are tried defensively and are harmless no-ops if absent.
    var AD_WINDOWS = ['smallAdv', 'bigAdv', 'Adv'];
    var AD_FUNCTIONS = ['open_small_Ads_window', 'show_small_Ads_window',
        'open_big_Ads_window', 'show_big_Ads_window'];

    // The stock Home reports 1 here when it opens and 0 when it closes, for the
    // advert process. It is a status, not a saved setting: report "closed".
    function disableIhsAd() {
        var s = service(); if (!s || config.keylog) return;
        try { s.setIhsStatusforAd(0); } catch (e) {}
    }
    function hideAd() {
        var s = service(); if (!s) return;
        var tv = s.tvServices || s;
        AD_WINDOWS.forEach(function (w) {
            try { tv.advMsg(w, 'HIDE_WIN '); } catch (e) {}
        });
    }

    // Neutralise the stock functions that re-open the promotion window, so it
    // does not pop back after being hidden. Guarded: only replace real functions.
    try {
        AD_FUNCTIONS.forEach(function (name) {
            if (typeof window[name] === 'function') {
                window['__stock_' + name] = window[name];
                window[name] = function () {};
            }
        });
    } catch (e) {}

    disableIhsAd();
    hideAd();

    // Permanent lightweight guard: the native process can re-show the promotion
    // at any time (notably when returning to the dash), so we never stop. One
    // advMsg per second is cheap and keeps every ad window closed for good.
    // It ends only when a restore clears the enable flag, so an open dashboard
    // returns to stock without waiting for a reboot.
    var guard = setInterval(function () { if (enabled()) hideAd(); else stop(); }, 1000);
    function onVisible() { if (!document.hidden) { disableIhsAd(); hideAd(); } }
    // Observes only: never cancels or stops an event, so the remote keeps working.
    var keys = [];
    function logKey(event) {
        var key = {type: event.type, code: event.keyCode || event.which, key: event.key,
            repeat: !!event.repeat, hidden: document.hidden, at: Date.now()};
        keys.push(key); if (keys.length > 60) keys.shift();
        try { localStorage.setItem('compact-home.keys.v1', JSON.stringify(keys)); } catch (e) {}
        report({event: 'key', key: key}, 0);
    }
    function stop() {
        clearInterval(guard);
        document.removeEventListener('visibilitychange', onVisible, false);
        window.removeEventListener('focus', hideAd, false);
        window.removeEventListener('keydown', hideAd, true);
        window.removeEventListener('keydown', logKey, true);
        window.removeEventListener('keyup', logKey, true);
        AD_FUNCTIONS.forEach(function (name) {
            if (window['__stock_' + name]) { window[name] = window['__stock_' + name]; delete window['__stock_' + name]; }
        });
    }

    // Re-hide the instant the dashboard regains focus or any key is pressed —
    // this catches the Home/Menu promotion before it is visible, rather than
    // waiting up to a second for the interval.
    try {
        document.addEventListener('visibilitychange', onVisible, false);
        window.addEventListener('focus', hideAd, false);
        window.addEventListener('keydown', hideAd, true);
        if (config.keylog) {
            window.addEventListener('keydown', logKey, true);
            window.addEventListener('keyup', logKey, true);
        }
    } catch (e) {}

    // Record the run on the TV too, so 'diagnose' can confirm it without a beacon.
    try {
        var record = JSON.parse(localStorage.getItem('compact-home.diag.v1') || '{}');
        record.runs = (record.runs || 0) + 1; record.runAt = Date.now(); record.mode = mode;
        localStorage.setItem('compact-home.diag.v1', JSON.stringify(record));
    } catch (e) {}
    report({event: 'ready', mode: mode, native: true, path: location.pathname}, 24);
}());
