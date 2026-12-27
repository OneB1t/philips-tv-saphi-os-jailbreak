/* Save the owner's Home UI and a reversible launcher hook in browser storage.
   The stock firmware files and app installation state are never modified. */
(function () {
    var config = window.__nativeHomeInstall;
    // The hook lives in localStorage['IHSMenuItems'], which the dashboard and the
    // content browser share on the same file:// origin. Allow installing from
    // either page so firmware that lands injection on the content browser
    // (TPM196E) can patch the same menu the dashboard reads at boot.
    if (location.protocol !== 'file:' || (location.pathname !== '/3rd/html5/php/dash/index.html'
        && location.pathname !== '/3rd/html5/php/ContentBrowser/content_browser.html')) return;
    var prefix = 'compact-home.', backupKey = prefix + 'stock-menu.v1';
    function report(data) {
        var image = new Image(); window.__nhInstallReport = image;
        image.src = config.base + '/event?data=' + encodeURIComponent(JSON.stringify(data));
    }
    // The dashboard stays loaded in its own hidden window and would keep running the
    // old Home until a power cut. The stock pages pass each other commands through
    // this channel; use it to start the new Home there in place, without a reload.
    function canHandOff() {
        return location.pathname !== '/3rd/html5/php/dash/index.html' && typeof mtvuiUtil !== 'undefined' && typeof mtvuiUtil.sendPlatWinEvent === 'function';
    }
    function handOff() {
        var token = Date.now(), code = "(function(){var r=localStorage.getItem('compact-home.runtime.v1');if(location.pathname!=='/3rd/html5/php/dash/index.html'||!r||r.length!==" + config.runtime.length +
            "||window.__nhHandoff===" + token + ")return;window.__nhHandoff=" + token + ";try{window.menu_info_tpv=JSON.parse(localStorage.getItem('IHSMenuItems'))}catch(e){}(0,eval)(r)}())";
        // The TV pastes messages unescaped into a quoted script string, so the message
        // itself must hold no quotes; the code travels through the shared storage.
        // Repeated in case the other window does not see the new storage yet; it runs once.
        localStorage.setItem('compactHomeHandoff', code);
        [300, 1500, 4000].forEach(function (delay) {
            setTimeout(function () {mtvuiUtil.sendPlatWinEvent(2, JSON.stringify({msgType:'execute', value:'eval(localStorage.compactHomeHandoff)'}));}, delay);
        });
    }
    try {
        var raw = localStorage.getItem('IHSMenuItems');
        var menu = JSON.parse(raw), patched = 0;
        if (!menu || !Array.isArray(menu.item)) throw new Error('Stock launcher configuration is unavailable.');
        var backup = localStorage.getItem(backupKey);
        if (!backup || backup.indexOf('data-compact-home=') >= 0) {
            // Never record leftover hooks as the stock menu if the backup was lost.
            var clean = JSON.parse(raw);
            clean.item.forEach(function (row) {(row.row2 || []).forEach(function (item) {
                if (item && typeof item.itemImg === 'string') item.itemImg = item.itemImg.split('" data-compact-home=')[0];
            });});
            backup = raw.indexOf('data-compact-home=') < 0 ? raw : JSON.stringify(clean);
        }
        // Mask only the stock document while the current rendering task finishes.
        // A zero-delay handoff avoids a visible stock menu without re-entering its
        // renderer. Always release the mask if the saved runtime fails to load.
        // The diag record proves the hook ran even if no beacon reaches the PC.
        var handler = "this.onload=null;this.onerror=null;if(localStorage.getItem('compact-home.enabled.v1')==='1'&&!window.__nhScheduled&&localStorage.getItem('compact-home.runtime.v1')){window.__nhScheduled=true;var K='compact-home.diag.v1';try{var D=JSON.parse(localStorage.getItem(K)||'{}');D.hooks=(D.hooks||0)+1;D.hookAt=Date.now();delete D.error;localStorage.setItem(K,JSON.stringify(D))}catch(e){};var root=document.documentElement,oldVisibility=root.style.visibility;root.style.visibility='hidden';try{var _s=getTvJspService();(_s.tvServices||_s).advMsg('smallAdv','HIDE_WIN ')}catch(e){};setTimeout(function(){try{(0,eval)(localStorage.getItem('compact-home.runtime.v1')||'')}catch(e){window.__nhScheduled=false;try{var E=JSON.parse(localStorage.getItem(K)||'{}');E.error=String(e);localStorage.setItem(K,JSON.stringify(E))}catch(x){}}finally{root.style.visibility=oldVisibility}},0)}";
        menu.item.forEach(function (row) {
            (row.row2 || []).forEach(function (item) {
                if (item && item.itemName === 'Reorder' && typeof item.itemImg === 'string') {
                    var original = item.itemImg.split('" data-compact-home=')[0];
                    item.itemImg = original + '" data-compact-home="1" onload="' + handler + '" onerror="' + handler;
                    patched++;
                }
            });
        });
        if (patched < 2) throw new Error('Expected launcher anchors were not found.');
        var request = new XMLHttpRequest();
        request.open('POST', config.base + '/backup', true);
        request.setRequestHeader('Content-Type', 'text/plain');
        request.onerror = function () {report({event:'install-error', message:'Backup could not reach the computer. No hook installed.'});};
        request.onload = function () {
            if (request.status !== 200) {report({event:'install-error', message:'Backup was not accepted. No hook installed.'});return;}
            try {
                localStorage.setItem(backupKey, backup);
                localStorage.setItem(prefix + 'runtime.v1', config.runtime);
                localStorage.removeItem(prefix + 'diag.v1');
                localStorage.removeItem(prefix + 'keys.v1');
                localStorage.setItem(prefix + 'enabled.v1', '1');
                localStorage.setItem('IHSMenuItems', JSON.stringify(menu));
                // Keep the stock launcher's own subsequent saves consistent.
                window.menu_info_tpv = menu;
                if (localStorage.getItem(prefix+'runtime.v1') !== config.runtime) throw new Error('Runtime storage verification failed.');
                report({event:'installed', anchors:patched, runtimeBytes:config.runtime.length, backupBytes:backup.length, storage:'localStorage', handoff:canHandOff()});
                if (location.pathname === '/3rd/html5/php/dash/index.html') {
                    // On the dashboard the runtime renders in place immediately.
                    (0,eval)(config.runtime);
                } else if (canHandOff()) {
                    handOff();
                } else {
                    // Installed from the content browser (TPM196E): load a fresh
                    // dashboard so its menu images fire the onload hook, exactly
                    // as a cold boot does.
                    var _s = getTvJspService();
                    (_s.utility || _s).notifyOpenUrl(JSON.stringify({URL:'file:///3rd/html5/php/dash/index.html', RESOLUTION:'1080P'}));
                }
            } catch(e) {
                localStorage.removeItem(prefix+'enabled.v1');
                localStorage.setItem('IHSMenuItems', backup);
                report({event:'install-error', message:String(e)});
            }
        };
        request.send(backup);
    } catch(e) {report({event:'install-error', message:String(e)});}
}());
