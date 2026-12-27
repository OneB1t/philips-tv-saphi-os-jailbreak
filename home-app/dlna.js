/* Runs inside the TV's own media browser, not in Home. Home stores this function
   as text and starts it through the "execute" window message that the stock UI
   uses between its windows. It opens a pinned server, folder or file with the
   browser's own functions, and lets the blue button pin the selected item.
   Videos from the network play on to the next one in the folder. */
function DlnaAgent(keys) {
    var w = window;
    if (typeof fileObj === 'undefined' || typeof mediaServerList === 'undefined' ||
        typeof curBrowserType === 'undefined' || curBrowserType !== BrowserType.Dlna) return;
    var BLUE = 406, PLAY = 415, FOLDER = 6, VIDEO = 3, PAGES = 60, toast = null, toastTimer = null, run = 0;
    var request = null;
    try { request = JSON.parse(localStorage.getItem(keys.request)); } catch (e) {}
    localStorage.removeItem(keys.request);

    // The page has no access to text.js, so Home hands the translations over.
    function t(text) {return keys.text && keys.text[text] || text;}
    function say(text) {
        if (!toast) {
            toast = document.createElement('div');
            toast.style.cssText = 'position:fixed;left:50%;top:60px;width:900px;margin-left:-450px;padding:22px 30px;box-sizing:border-box;' +
                'background:#24404f;color:#fff;font-size:30px;text-align:center;border-radius:18px;z-index:99999';
            document.body.appendChild(toast);
        }
        toast.textContent = text; toast.style.display = 'block';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () {toast.style.display = 'none';}, 4000);
    }
    function browsing() {
        return contentBrowserObj.curShowMode === contentBrowserObj.ShowMode.Browser && !isDialogShow();
    }
    function nameOf(item, root) {
        return String((root || !item.mediaInfo || item.SERVER_NAME ? item.SERVER_NAME : item.mediaInfo.mediaName) || '');
    }
    function pin() {
        var item = fileObj.infoList && fileObj.infoList[fileObj.focusIndex];
        if (!item) return;
        var path = fileObj.floderStack.map(function (level, i) {return nameOf(level, i === 0);});
        var name = nameOf(item, fileObj.isRootNode);
        if (!name) return;
        path.push(name);
        var type = fileObj.isRootNode ? FOLDER : Number(item.mediaInfo && item.mediaInfo.mediaType);
        if ([1, 2, 3, FOLDER].indexOf(type) < 0) {say(t('This item cannot be added to Home.')); return;}
        var list = [];
        try { list = JSON.parse(localStorage.getItem(keys.pins)) || []; } catch (e) {}
        var same = JSON.stringify(path), next = 1;
        if (list.some(function (p) {next = Math.max(next, p.n + 1); return JSON.stringify(p.path) === same;})) {
            say(t('Already on Home: ') + name); return;
        }
        list.push({n:next, name:name, path:path, type:type, fresh:true});
        try { localStorage.setItem(keys.pins, JSON.stringify(list)); } catch (e) {say(t('Could not be saved.')); return;}
        say(t('Added to Home: ') + name);
    }
    function blue(event) {
        if ((event.which || event.keyCode) !== BLUE || !browsing()) return false;
        event.preventDefault(); event.stopImmediatePropagation();
        if (event.type === 'keydown' && !event.repeat) try { pin(); } catch (e) {say(t('Could not be added.'));}
        return true;
    }
    function same(a, b) {return !!a && !!b && a.mediaInfo.fileObjId === b.mediaInfo.fileObjId;}
    // "Part 2" comes before "Part 10", whatever order the server uses.
    function byName(a, b) {
        var x = nameOf(a).toLowerCase().split(/(\d+)/), y = nameOf(b).toLowerCase().split(/(\d+)/);
        for (var i = 0; i < Math.max(x.length, y.length); i++) {
            if (x[i] === y[i]) continue;
            if (x[i] === undefined || y[i] === undefined) return x[i] === undefined ? -1 : 1;
            if (i % 2 && Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
            return x[i] < y[i] ? -1 : 1;
        }
        return 0;
    }
    // "S02E10" decides when every video has it; file names in one folder can differ.
    function byEpisode(list) {
        var keys = list.map(function (item) {return /s(\d{1,2})[\s._-]*e(\d{1,3})/i.exec(nameOf(item));});
        if (!keys.every(Boolean)) return list.sort(byName);
        return list.map(function (item, i) {return {item:item, at:keys[i][1] * 1000 + Number(keys[i][2])};})
            .sort(function (a, b) {return a.at - b.at || byName(a.item, b.item);}).map(function (x) {return x.item;});
    }
    // "Show", "Show2", "Show S02" and "Season 2" are seasons; "Films 2024" is not.
    function season(name) {
        var word = '(?:season|series|série|serie|sezóna|sezona|řada|rada|s)';
        var last = new RegExp('^(.*?)(?:(?:^|[\\s._-]+)' + word + ')?[\\s._-]*0*(\\d{1,2})$', 'i').exec(name);
        var first = new RegExp('^0*(\\d{1,2})[\\s._-]*' + word + '$', 'i').exec(name);
        if (first) return {show:'', number:Number(first[1]), marked:true};
        if (last && !/\d$/.test(last[1])) return {show:last[1].replace(/[\s._-]+$/, '').toLowerCase(), number:Number(last[2]), marked:true};
        return {show:name.toLowerCase(), number:1};
    }
    function seasons(items) {
        return (items || []).filter(function (item) {return item.mediaInfo && Number(item.mediaInfo.mediaType) === FOLDER;})
            .map(function (item) {var s = season(nameOf(item)); s.name = nameOf(item); return s;})
            .sort(function (a, b) {return a.number - b.number;});
    }
    // The folder next to this one with the following season of the same show.
    function nextSeason() {
        var levels = fileObj.floderStack, parent = levels[levels.length - 2], path = JSON.parse(folder());
        if (!parent || !parent.mediaInfo) return null;
        var total = parseInt(parent.mediaInfo.subItemNum, 10), now = season(path[path.length - 1]);
        var next = !(total > 1 && total <= PAGES * 15) ? null : seasons(dlnaObj.getDmpFilePageData(
            {devId:parent.mediaInfo.parentDevId, objectId:parent.objectId, dlnaInfoEndIndex:0}, total, total, 0)).filter(function (s) {
            return s.show === now.show && s.number > now.number;
        })[0];
        return next ? path.slice(0, -1).concat(next.name) : null;
    }
    function videos() {
        return byEpisode((fileObj.infoList || []).filter(function (item) {
            return item.mediaInfo && Number(item.mediaInfo.mediaType) === VIDEO;
        }));
    }
    function folder() {return JSON.stringify(fileObj.floderStack.map(function (level, i) {return nameOf(level, i === 0);}));}
    function loadPage() {
        var before = fileObj.infoList.length;
        if (before >= fileObj.totalNum) return false;
        fileObj.getOnePageInfo();
        return fileObj.infoList.length > before;
    }
    // Remembers which video of a folder comes next; without a name it forgets.
    function remember(where, name) {
        var list = places().filter(function (p) {return p.folder !== where;});
        if (name) list.unshift({folder:where, video:name});
        try { localStorage.setItem(keys.last, JSON.stringify(list.slice(0, 40))); } catch (e) {}
    }
    function places() {
        try { return JSON.parse(localStorage.getItem(keys.last)) || []; } catch (e) {return [];}
    }
    // One shared object per page: the agent can be started again in the same page.
    function hookPlayer(state) {
        var playVideo = contentBrowserObj.playVideo, playback = videoPlayObj.playback, playMode = videoPlayObj.playMode;
        var getPlayInfo = fileObj.getPlayInfo, showStopInfo = w.showStopInfoDialog;
        function neighbour(direction, wrap) {
            if (state.folder === folder()) {
                var shown = fileObj.infoList.length, pages = 0;
                while (pages++ < PAGES && loadPage()) {}
                if (fileObj.infoList.length > shown) setFileInfoList('file_folder_ul', fileObj.infoList, shown);
                state.videos = videos();
            }
            var list = state.videos || [], at = -1;
            list.forEach(function (item, i) {if (same(item, videoPlayObj.curPlayInfo)) at = i;});
            return at < 0 ? null : list[at + direction] || (wrap && direction > 0 ? list[0] : null);
        }
        contentBrowserObj.playVideo = function (obj, type, all) {
            var mine = obj === fileObj && type === SourceType.Dmp;
            state.folder = mine ? folder() : null; state.videos = mine ? videos() : null;
            return playVideo.call(this, obj, type, mine ? true : all);
        };
        videoPlayObj.playback = function (automatic) {
            state.resume = !!state.folder && (automatic === true || state.starting); state.starting = false;
            if (state.folder && this.curPlayInfo && this.curPlayInfo.mediaInfo) remember(state.folder, nameOf(this.curPlayInfo));
            return playback.apply(this, arguments);
        };
        fileObj.getPlayInfo = function (ask) {
            if (!state.folder || ask.mediaType !== VIDEO || typeof ask.isNext === 'undefined' || ask.isShuffle) return getPlayInfo.apply(this, arguments);
            var item = neighbour(ask.isNext ? 1 : -1, ask.isRepeat);
            if (item && state.folder === folder()) fileObj.focusIndex = fileObj.infoList.indexOf(item);
            return item;
        };
        videoPlayObj.playMode = function (action) {
            var where = state.folder, next = null, season = null, on = this.isPlayAll;
            // A lost connection must not run through the whole folder.
            if (where && action === 'error') this.isPlayAll = false;
            if (where && action === 'end') next = neighbour(1, false);
            if (where && action === 'end' && on && !next && !this.getRepeat() && where === folder()) try { season = nextSeason(); } catch (e) {}
            var result = playMode.apply(this, arguments);
            if (where && action === 'end' && !this.curPlayInfo) {
                remember(where, next && nameOf(next));
                if (season) setTimeout(function () {open(season, FOLDER, true);}, 500);
            }
            return result;
        };
        // Nobody may be holding the remote: continue a half-watched video by itself.
        w.showStopInfoDialog = function () {
            if (state.folder && state.resume) stopInfoBtnNotify(1); else showStopInfo.apply(this, arguments);
        };
    }
    function playKey(event) {
        if ((event.which || event.keyCode) !== PLAY || !browsing() || fileObj.isRootNode) return;
        var item = fileObj.infoList && fileObj.infoList[fileObj.focusIndex];
        if (!item || !item.mediaInfo || Number(item.mediaInfo.mediaType) !== FOLDER) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (event.type === 'keydown' && !event.repeat)
            open(JSON.parse(folder()).concat(nameOf(item)), FOLDER, 'key', fileObj.floderStack.length);
    }
    function open(path, type, play, from) {
        w.__compactDlna.stop();
        w.__compactDlna.stop = function () {run++;};
        var mine = ++run, restarts = 0, waited = 0, pages = 0, step = from || 0;
        function later(ms) {setTimeout(function () {if (mine === run) try { go(); } catch (e) {stop(t('Could not open ') + path[Math.min(step, path.length - 1)]);}}, ms);}
        function stop(text) {run++; waitLoading(false); if (text) say(text);}
        function find() {
            for (var i = 0; i < (fileObj.infoList || []).length; i++)
                if (nameOf(fileObj.infoList[i], step === 0) === path[step]) return i;
            return -1;
        }
        function start(index) {
            clearFocusTimeoutResult();
            fileObj.focusIndex = index;
            doRefreshLayout();
            var row = $('#file_folder_ul li').eq(index).attr('id');
            stop();
            w.__compactDlna.state.starting = !!play;
            file_key_dispatch_dom_vk_return(row, !!play);
        }
        function startFolder() {
            if (pages++ < PAGES && loadPage()) {later(10); return;}
            var list = videos(), where = folder(), last = places().filter(function (p) {return p.folder === where;})[0];
            if (!list.length) {
                // Only seasons here: go to the one played last, or to the first.
                var parts = seasons(fileObj.infoList).filter(function (s) {return s.marked;});
                var opened = places().map(function (p) {return JSON.parse(p.folder);}).filter(function (p) {
                    return p.length === path.length + 1 && JSON.stringify(p.slice(0, -1)) === where &&
                        parts.some(function (s) {return s.name === p[p.length - 1];});
                })[0];
                if (parts.length) {path = path.concat(opened ? opened[opened.length - 1] : parts[0].name); pages = 0; later(0); return;}
            }
            if (!list.length) {doRefreshLayout(); stop(play === 'key' ? t('No videos directly in this folder.') : ''); return;}
            var item = list.filter(function (v) {return last && nameOf(v) === last.video;})[0] || list[0];
            say((item === list[0] ? t('Playing ') : t('Continuing with ')) + nameOf(item));
            start(fileObj.infoList.indexOf(item));
        }
        function go() {
            // The browser returns to its server list when a server announces itself.
            if (fileObj.floderStack.length !== step) {
                if (++restarts > 3) {stop(t('Could not open ') + path[path.length - 1]); return;}
                step = 0; pages = 0; clearFocusTimeoutResult(); fileObj.initRoot();
            }
            if (step === path.length) {startFolder(); return;}
            var index = find();
            if (index < 0) {
                if (step === 0) {
                    if ((waited += 500) > 30000) {stop(t('Server not found: ') + path[0]); return;}
                    later(500); return;
                }
                var before = fileObj.infoList.length;
                if (before < fileObj.totalNum && pages++ < 60) fileObj.getOnePageInfo();
                if (fileObj.infoList.length > before) {later(10); return;}
                doRefreshLayout(); stop(t('Not found: ') + path[step]); return;
            }
            clearFocusTimeoutResult();
            fileObj.focusIndex = index;
            if (step === path.length - 1 && type !== FOLDER) {
                start(index);
                return;
            }
            fileObj.childNode.clearInfo();
            fileObj.childNode.getNodes(fileObj.infoList[index], fileObj.isRootNode);
            if (!fileObj.childNode.nodeList.length) {doRefreshLayout(); stop(t('Empty folder: ') + path[step]); return;}
            change_current_path(true);
            step++; pages = 0;
            if (step === path.length && !play) {stop(); return;}
            clearFocusTimeoutResult(); waitLoading(true);
            later(50);
        }
        say(t('Opening ') + path[path.length - 1]);
        later(0);
    }
    if (!w.__compactDlna) {
        w.__compactDlna = {stop:function () {run++;}, state:{}};
        try { hookPlayer(w.__compactDlna.state); } catch (e) {}
        // Any navigation key hands control straight back to the user.
        w.addEventListener('keydown', function (event) {
            if ([13, 37, 38, 39, 40, 461].indexOf(event.which || event.keyCode) >= 0) w.__compactDlna.stop();
            blue(event); playKey(event);
        }, true);
        w.addEventListener('keyup', function (event) {blue(event); playKey(event);}, true);
        try { dlnaColorKeyData[3].name = t('Add to Home'); initColorKeyBar(dlnaColorKeyData); } catch (e) {}
    }
    if (request && request.path && request.path.length) {
        open(request.path, request.type, request.play);
    }
}
