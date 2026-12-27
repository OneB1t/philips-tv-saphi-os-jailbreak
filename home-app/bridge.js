/* Calls and parameters come from this firmware's native dashboard.
   The live TV has verified YouTube launch and input enumeration. */
var HomeTV = (function () {
    var host = window, session = !!window.NativeHome;
    try {
        if (window.parent !== window && window.parent.NativeHome &&
            window.parent.location.protocol === "file:" &&
            window.parent.location.pathname === "/3rd/html5/php/dash/index.html") {
            host = window.parent; session = true;
        }
    } catch (e) {}
    var live = host.location.protocol === "file:" && host.location.pathname === "/3rd/html5/php/dash/index.html" && typeof host.TV_JSP === "function";
    var inputs = null, installed = {}, registryLoaded = false;
    var builtin = {'4823':'youtube','5048':'netflix','5443':'OpenInternet','20004340':'OpenInternet',
        '3059':'appGallery','20004337':'appGallery','20004317':'SmartTVHome','20004342':'SmartTVHome',
        '5446':'amazon','20004366':'amazon','20004333':'CuTV','20004318':'VOD'};
    function text(value) {return typeof HomeText === 'function' ? HomeText(value) : value;}
    // TPM186E groups native calls in namespaces; TPM196E puts them directly on
    // the service, where compat.js may alias the namespaces to the service.
    function native(name) {var s = host.getTvJspService(); return s && s[name] || s;}
    function flat() {var s = host.getTvJspService(); return !s.tvServices || s.tvServices === s;}
    function decode(value) {try {return decodeURI(value || '');} catch(e) {return value || '';}}
    function readApps(rows, authoritative) {
        var next = authoritative ? {} : installed;
        (rows || []).forEach(function (item) {
            var appID = decode(item.applicationId || item.appID), name = decode(item.applicationName || item.itemName);
            if (!appID || !name) return;
            var nativeName = builtin[appID.split('_')[0]], id = nativeName || 'app:' + appID;
            var icon = item.applicationIconURI || item.itemImg || '';
            if (icon.indexOf('/') === 0) icon = 'file://' + icon;
            if (!/^(file:\/\/\/3rd(?:_rw)?\/|https?:\/\/)/.test(icon) || /["<>]/.test(icon)) icon = '';
            next[id] = {id:id, name:name, appID:appID, nativeName:nativeName || 'Null',
                url:item.applicationURL || item.onEnterNettvURL || 'Null', icon:icon,
                symbol:id==='youtube' ? '▶' : id==='netflix' ? 'N' : id==='OpenInternet' ? '◎' : name.charAt(0),
                style:nativeName || 'installed'};
        });
        installed = next;
    }
    function appList() {
        requireNative();
        try { if (!registryLoaded) {
            var menu = JSON.parse(host.localStorage.getItem('IHSMenuItems'));
            (menu.item || []).filter(function (row) {return row.row1==='Apps';}).forEach(function (row) {readApps(row.row2, false);});
        }} catch(e) {}
        return Object.keys(installed).map(function (id) {
            var item = installed[id];
            return {id:id,name:item.name,icon:item.icon,symbol:item.symbol,style:item.style};
        });
    }
    // Every input can be pinned next to the apps. The last good list is kept, so a
    // source list that is not ready after power-on does not drop a pinned tile.
    function inputNames() {
        var key = 'compact-home.inputs.v1', list = [], old = null;
        try {old = host.localStorage.getItem(key);} catch(e) {}
        try {
            inputs = inputs || new host.InputSource();
            list = (inputs.getInputList() || []).map(function (item) {return {id:String(item.id), name:item.aName || item.oName || item.name, port:item.oName || item.name};});
            var now = JSON.stringify(list);
            if (list.length && now !== old) host.localStorage.setItem(key, now);
        } catch(e) {}
        if (!list.length) try {list = JSON.parse(old) || [];} catch(e) {}
        return list;
    }
    function inputSymbol(item) {
        return item.id === '1_3' ? 'SAT' : /^1(_[12])?$/.test(item.id) ? 'TV' : item.id === '1_99' ? 'Cast' : /HDMI/i.test(item.port) ? 'HDMI' : 'AV';
    }
    function shortcuts() {
        var names = {}, list = inputNames();
        list.forEach(function (item) {names[item.id] = item.port;});
        // Only the TPM196E window messages and service codes have been checked.
        var extra = !flat() ? [] : liveTiles().concat(pins().map(function (pin) {
            return {id:'dlna:' + pin.n, name:pin.name, icon:'', symbol:pin.type === 6 ? '▤' : pin.type === 2 ? '♪' : pin.type === 1 ? '▣' : '▶', style:'source'};
        }).concat([{id:'service', name:text('Service information'), icon:'', symbol:'i', style:'source'}]));
        return [
            {id:'source:1_8', name:(names['1_8'] || text('Network')) + ' (DLNA)', icon:'', symbol:'⇄', style:'source'},
            {id:'source:1_7', name:names['1_7'] || 'USB', icon:'', symbol:'USB', style:'source'}
        ].concat(list.filter(function (item) {return item.id !== '1_7' && item.id !== '1_8';}).map(function (item) {
            return {id:'source:' + item.id, name:item.name, icon:'', symbol:inputSymbol(item), style:'source'};
        }), extra);
    }
    var DLNA = {request:'compact-home.dlna.request', pins:'compact-home.dlna.v1', last:'compact-home.dlna.last.v1', agent:'compactHomeDlnaAgent',
        text:typeof HomeTexts === 'object' && HomeTexts[HomeConfig.language] || {}}, opening = 0;
    // Tiles whose text changes: the video to continue with and the sleep timer.
    function liveTiles() {
        if (!flat()) return [];
        var last = null, minutes = 0;
        try {last = (JSON.parse(host.localStorage.getItem(DLNA.last)) || [])[0]; if (last) last.path = JSON.parse(last.folder);} catch(e) {last = null;}
        try {minutes = sleepTimer();} catch(e) {}
        return [
            {id:'continue', name:text('Continue watching'), icon:'', symbol:'▶', style:'continue', hidden:!last, detail:last ? episode(last.path[last.path.length - 1], last.video) : ''},
            {id:'sleep', name:text('Sleep timer'), icon:'', symbol:minutes ? minutes + ' min' : '☾', style:'source'}
        ];
    }
    // "Show.S01E02.Name.1080p.WEB-DL.x264" reads better as "Show S01E02 Name".
    function episode(folder, name) {
        var short = name.replace(/[._]+/g, ' ').replace(/(\S)\s+(?:\(?\d{3,4}[pi]\b|web\b|web-?dl|webrip|bluray|hdtv|dvdrip|hevc|x26[45]|h ?26[45]).*$/i, '$1').replace(/^\s+|\s+$/g, '');
        return short.length < 9 ? folder + ' · ' + short : short;
    }
    // The stock Home sets the same value: minutes until the TV switches off, 0 is off.
    function sleepTimer(minutes) {
        requireNative();
        var tv = new host.MtvObj(), key = 'g_custom_base__sleep_timer';
        if (minutes !== undefined) tv.acfgSetConfigValue(key, minutes);
        return Math.max(0, Number(tv.acfgGetConfigValue(key)) || 0);
    }
    function pins() {
        try {
            return (JSON.parse(host.localStorage.getItem(DLNA.pins)) || []).filter(function (p) {
                return p && p.n > 0 && p.name && p.path && p.path.length;
            });
        } catch(e) {return [];}
    }
    function savePins(list) {host.localStorage.setItem(DLNA.pins, JSON.stringify(list));}
    // Ids pinned in the media browser since the last call.
    function newPins() {
        var list = pins(), fresh = list.filter(function (p) {return p.fresh;});
        if (fresh.length) {fresh.forEach(function (p) {delete p.fresh;}); savePins(list);}
        return fresh.map(function (p) {return 'dlna:' + p.n;});
    }
    function removePin(id) {savePins(pins().filter(function (p) {return 'dlna:' + p.n !== id;}));}
    // The media browser needs a moment to load, so repeat until it takes the request.
    // The TV pastes messages unescaped into a quoted script string: a message must
    // hold no ' and no escaped quotes, or it is lost without an error.
    function startAgent(request) {
        var mine = ++opening, left = 15;
        host.localStorage.setItem(DLNA.agent, '(' + DlnaAgent + ')(' + JSON.stringify(DLNA) + ')');
        host.localStorage.setItem(DLNA.request, JSON.stringify(request));
        function send() {
            if (mine !== opening || !host.localStorage.getItem(DLNA.request)) return;
            if (!left--) {host.localStorage.removeItem(DLNA.request); return;}
            host.mtvuiUtil.sendPlatWinEvent(1, JSON.stringify({msgType:'execute', value:'eval(localStorage.' + DLNA.agent + ')'}));
            setTimeout(send, 1000);
        }
        setTimeout(send, 1200);
    }
    // Customer Service Menu: the TV's read-only information screen. It opens only
    // by its remote code, sent here through the TV's own remote-control service.
    function serviceInfo() {
        requireNative();
        leave();
        '123654'.split('').forEach(function (digit, i) {
            setTimeout(function () {
                var xhr = new XMLHttpRequest();
                xhr.open('POST', 'http://127.0.0.1:1925/6/input/key', true);
                xhr.send(JSON.stringify({key:'Digit' + digit}));
            }, 2000 + i * 400);
        });
        report('service', 'csm');
    }
    function refreshApps(callback) {
        requireNative();
        var xhr = new (host.XMLHttpRequest || XMLHttpRequest)();
        xhr.open('GET','file:///3rd_rw/html5/dash/HomeMenu/current/app/appsInstalled.txt',true);
        xhr.timeout = 7000;
        xhr.onload = function () {
            try {
                var data = JSON.parse(xhr.responseText);
                if (!Array.isArray(data.applicationInstalled)) throw new Error('Invalid app registry');
                readApps(data.applicationInstalled,true);
                registryLoaded = true;
                // Return the authoritative file without re-merging stale menu entries.
                callback(Object.keys(installed).map(function (id) {
                    var a=installed[id];return {id:id,name:a.name,icon:a.icon,symbol:a.symbol,style:a.style};
                }));
            } catch(e) {callback(null);}
        };
        xhr.onerror = xhr.ontimeout = function () {callback(null);};
        xhr.send();
        return xhr;
    }
    function requireNative() { if (!live) throw new Error("Preview only. No TV command was sent."); }
    function report(action, value) { if (session) host.NativeHome.report({event:"action", action:action, value:value}); }
    function leaving() { if (session && host.NativeHome.leaving) host.NativeHome.leaving(); }
    function leave() { leaving(); host.mtvuiUtil.gotoSysPage("sys_index", true); }
    function connectedInputs() {
        requireNative();
        inputs = inputs || new host.InputSource();
        var list = inputs.getInputList(), result = [], seen = {};
        var cec = [], cecFailed = false;
        try {cec = host.ipsCECObj.getConnectedDeviceList() || [];} catch(e) {cecFailed = true;}
        cec.forEach(function (device) {
            var match = list.filter(function (item) {
                var port = /^HDMI\s*(\d+)/i.exec(item.oName || item.name);
                return port && Number(port[1]) === Number(device.idx);
            })[0];
            if (!match || seen[match.id]) return;
            seen[match.id] = true;
            var name = String(device.osd_name || '').replace(/^\s+|\s+$/g, '');
            if (/^(unknown(?: device)?|undefined|null)$/i.test(name)) name = '';
            result.push({id:match.id, name:match.aName || name || match.name,
                port:match.oName || match.name, kind:'hdmi', active:!!match.active});
        });
        // A non-CEC device can still be detected on the active input when the
        // native signal-loss flag explicitly reports a valid signal. Never
        // treat a selected port alone, a null result, or an exception as proof.
        try {
            var selected = list.filter(function (item) {return item.active && /^HDMI\s*\d/i.test(item.oName || item.name);})[0];
            var signal = selected && !seen[selected.id] && new host.MtvObj().acfgGetConfigValue('g_custom_base__signal_loss');
            if (selected && !seen[selected.id] && (signal === 0 || signal === false)) {
                result.push({id:selected.id,name:selected.aName || selected.name,
                    port:selected.oName || selected.name,kind:'hdmi',active:true});
            }
        } catch(e) {}
        // The native mount list contains only USB media currently present.
        try {
            var service = native('mmpServices');
            var mounted = service && service.getMountPointList('');
            var mounts = mounted ? JSON.parse(mounted).ITEMS : [];
            if (mounts && mounts.length) {
                var names = mounts.filter(function (item) {return /^\/mnt\/usb\//.test(item.PATH || '');})
                    .map(function (item) {return item.LABEL || text('USB storage');});
                if (names.length) result.push({id:'1_7', name:names.join(' · '), port:'USB', kind:'usb', active:false});
            }
        } catch (e) {}
        if (cecFailed && !result.length) throw new Error('Device detection is unavailable.');
        return result;
    }
    function source(id, request) {
        requireNative();
        inputs = inputs || new host.InputSource();
        if (id === "1") {
            var television = inputs.getInputList().filter(function (item) {return /^1_[123]$/.test(item.id);});
            if (television.length) id = television[0].id;
        }
        if (inputs.checkTimeShift()) throw new Error("Stop time-shift playback on the TV before changing source.");
        // USB, Network (DLNA) and Miracast are pages, not inputs: on TPM196E
        // selecting one opens it and closes Home. Leaving again afterwards
        // would replace that page with the empty TV page.
        var opensPage = flat() && /^1_(7|8|99)$/.test(id);
        if (opensPage) leaving();
        var result = inputs.setInputSource(id);
        if (result === false || result === null) throw new Error("The TV did not accept the source change.");
        if (!opensPage) leave();
        else if (id === '1_8') try {startAgent(request || {path:[]});} catch(e) {report('dlna-agent', String(e));}
        report("source", id);
    }
    return {
        live: live,
        session: session,
        connectedInputs: connectedInputs,
        installedApps: appList,
        shortcuts: shortcuts,
        newPins: newPins,
        liveTiles: liveTiles,
        sleepTimer: sleepTimer,
        removePin: removePin,
        serviceInfo: serviceInfo,
        refreshApps: refreshApps,
        app: function (id) {
            requireNative();
            if (id.indexOf('source:') === 0) {source(id.slice(7)); return;}
            if (id === 'continue') {
                var last = (JSON.parse(host.localStorage.getItem(DLNA.last)) || [])[0];
                if (!last) throw new Error('Nothing to continue.');
                source('1_8', {path:JSON.parse(last.folder), type:6, play:true}); return;
            }
            if (id.indexOf('dlna:') === 0) {
                var pin = pins().filter(function (p) {return 'dlna:' + p.n === id;})[0];
                if (!pin) throw new Error('This shortcut no longer exists.');
                source('1_8', {path:pin.path, type:pin.type, play:true}); return;
            }
            if (!Object.keys(installed).length) appList();
            var app = installed[id];
            if (!app) throw new Error('This app is not in the TV’s installed app list.');
            var url = app.nativeName === 'Null' ? app.url : 'Null';
            if (url !== 'Null' && !/^https?:\/\//.test(url)) throw new Error('This app uses an unsupported launch method.');
            leave();
            var appID = app.nativeName === 'Null' ? app.appID : 'Null', nativeName = app.nativeName;
            if (flat()) {
                // Same request the TPM196E stock Home sends.
                if (/^3983(_|$)/.test(appID)) {appID = url = 'Null'; nativeName = 'Rakuten';}
                native('tvServices').StartSmartTVApp(JSON.stringify({PARAMETER:{ComID:0,AppID:appID,URL:url,AppName:nativeName,REQUEST:'SET'}}));
            } else native('tvServices').StartSmartTVApp(0, appID, url, nativeName);
            report("app", id);
        },
        settings: function () {
            requireNative();
            native('utility').startNativeApp(JSON.stringify({PARAMETER:{VALUE:"AllSettings",REQUEST:"MODIFY"}}));
            leave();
            report("settings", true);
        },
        inputs: function () {
            requireNative();
            inputs = inputs || new host.InputSource();
            var list = inputs.getInputList();
            if (!list || !list.length) throw new Error("The TV did not return its sources.");
            return list.map(function (item) { return {id:item.id, name:item.name, active:!!item.active}; });
        },
        source: source,
        back: function () { requireNative(); leave(); },
        systemKey: function (key) { if (live) return host.mtvuiUtil.procSysKey(key); }
    };
}());
