/* Read-only report of the saved hook, its boot record and key log. Works from the
   content browser, so it does not depend on the dashboard or the hook running. */
(function () {
    var base = window.__nativeHomeDiagnoseBase, images = window.__nhDiagnoseImages = [];
    function send(event, data) {
        data.event = event;
        var image = new Image(); images.push(image);
        image.src = base + '/event?data=' + encodeURIComponent(JSON.stringify(data));
    }
    function attempt(callback) { try { return callback(); } catch (e) { return 'error: ' + e; } }
    function stored(key) {
        return attempt(function () { return JSON.parse(localStorage.getItem('compact-home.' + key)); });
    }
    // Hooked anchors dropping to 0 means the stock dashboard rewrote its menu.
    var menu = attempt(function () {
        var anchors = 0, hooked = 0;
        JSON.parse(localStorage.getItem('IHSMenuItems')).item.forEach(function (row) {
            (row.row2 || []).forEach(function (item) {
                if (!item || item.itemName !== 'Reorder') return;
                anchors++;
                if (String(item.itemImg).indexOf('data-compact-home=') >= 0) hooked++;
            });
        });
        return {anchors: anchors, hooked: hooked};
    });
    send('diagnostics', {path: location.pathname, agent: navigator.userAgent, now: Date.now(), menu: menu,
        enabled: localStorage.getItem('compact-home.enabled.v1') === '1',
        runtimeBytes: (localStorage.getItem('compact-home.runtime.v1') || '').length,
        backup: localStorage.getItem('compact-home.stock-menu.v1') !== null, record: stored('diag.v1')});
    send('diagnostics-keys', {keys: stored('keys.v1')});
    // The firmware's own wrappers show which arguments these calls expect.
    function source(callback) { return attempt(function () { return String(callback()).slice(0, 1500); }); }
    send('diagnostics-api', {
        setIhsStatusforAd: source(function () { return getTvJspService().setIhsStatusforAd; }),
        gotoSysPage: source(function () { return mtvuiUtil.gotoSysPage; }),
        procSysKey: source(function () { return mtvuiUtil.procSysKey; })
    });
}());
