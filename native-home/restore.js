/* Recovery also works when the custom dashboard is suspended or unloaded. */
(function () {
    if (location.pathname !== '/3rd/html5/php/dash/index.html'
        && location.pathname !== '/3rd/html5/php/ContentBrowser/content_browser.html') return;
    function report(data) {
        var image = new Image(); window.__nhRestoreReport = image;
        image.src = window.__nativeHomeRestoreBase + '/event?data=' + encodeURIComponent(JSON.stringify(data));
    }
    var backup = localStorage.getItem('compact-home.stock-menu.v1'), source = 'backup';
    localStorage.removeItem('compact-home.enabled.v1');
    try {
        try {
            if (!Array.isArray(JSON.parse(backup).item) || backup.indexOf('data-compact-home=') >= 0) throw new Error('invalid');
        } catch (e) {
            // Without a usable backup, remove exactly what install.js appended.
            backup = localStorage.getItem('IHSMenuItems');
            source = 'not-hooked';
            var current = JSON.parse(backup);
            if (!current || !Array.isArray(current.item)) throw new Error('No valid launcher menu or backup was found');
            if (backup.indexOf('data-compact-home=') >= 0) {
                current.item.forEach(function (row) {(row.row2 || []).forEach(function (item) {
                    if (item && typeof item.itemImg === 'string') item.itemImg = item.itemImg.split('" data-compact-home=')[0];
                });});
                backup = JSON.stringify(current);
                source = 'unhooked';
            }
        }
        if (backup.indexOf('data-compact-home=') >= 0) throw new Error('The menu still contains the hook');
        localStorage.setItem('IHSMenuItems', backup);
        if (localStorage.getItem('IHSMenuItems') !== backup) throw new Error('Stock menu restore verification failed');
        window.menu_info_tpv = JSON.parse(backup);
    } catch (e) {
        // The enable flag is already gone, so any remaining hook does nothing.
        report({event:'restore-error', message:String(e)});
        return;
    }
    localStorage.removeItem('compact-home.runtime.v1');
    localStorage.removeItem('compact-home.stock-menu.v1');
    localStorage.removeItem('compact-home.diag.v1');
    localStorage.removeItem('compact-home.keys.v1');
    localStorage.removeItem('compactHomeHandoff');
    localStorage.removeItem('compactHomeDlnaAgent');
    localStorage.removeItem('compact-home.dlna.last.v1');
    localStorage.removeItem('compact-home.inputs.v1');
    localStorage.removeItem('compact-home.tiles.v1');
    try {var _s=getTvJspService();(_s.tvServices||_s).advMsg('smallAdv', 'SEND_EVENT var s=document.getElementById("compact-home-hide-ad");if(s)s.parentNode.removeChild(s);');} catch(e) {}
    report({event:'stock-restored', menuRestored:source !== 'not-hooked', source:source});
    setTimeout(function () {window.location.reload();}, 300);
}());
