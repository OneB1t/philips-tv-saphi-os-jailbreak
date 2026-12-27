/* English is the text in the sources; other languages are looked up by it.
   Set HomeConfig.language. A missing entry stays English. */
var HomeTexts = {cs:{
    // Page
    'Home':'Domů', 'Customize':'Upravit', 'Your favourites':'Oblíbené', 'Connected devices':'Připojená zařízení',
    'A little escape.':'Malý únik.', 'Right at home.':'Přímo doma.', 'Your favourites. Your space.':'Vaše oblíbené. Váš prostor.',
    'Live TV':'Televize', 'All sources':'Všechny zdroje', 'Settings':'Nastavení', 'New view':'Nový pohled',
    'Browse':'Procházet', 'Select':'Vybrat', 'Back / Esc to close':'Zavřete tlačítkem Zpět',
    'WELCOME HOME':'VÍTEJTE DOMA', 'GOOD MORNING':'DOBRÉ RÁNO', 'GOOD AFTERNOON':'DOBRÉ ODPOLEDNE', 'GOOD EVENING':'DOBRÝ VEČER',
    'Edit':'Upravit', 'Add apps':'Přidat aplikace', 'Installed apps: ':'Nainstalované aplikace: ', 'Current':'Právě zvoleno',
    'Detected by your TV':'Rozpoznáno televizí', 'Preview device':'Ukázkové zařízení', 'DESIGN PREVIEW':'NÁHLED',
    'No devices detected. Switch on your device, or open All sources.':'Žádné zařízení nebylo nalezeno. Zapněte ho, nebo otevřete Všechny zdroje.',
    'Device detection is unavailable. You can still use All sources.':'Zařízení teď nejde rozpoznat. Všechny zdroje můžete použít dál.',
    // Names of our own tiles
    'Continue watching':'Pokračovat ve sledování', 'Sleep timer':'Časovač vypnutí', 'Service information':'Servisní informace', 'Network':'Síť', 'USB storage':'USB disk',
    // Dialogs
    'Your app library':'Knihovna aplikací',
    'OK adds or removes a tile. Left / Right moves it.':'OK dlaždici přidá nebo odebere. Šipky vlevo a vpravo ji posunou.',
    ' On Home, the blue button removes the selected tile. For a DLNA folder or video: open Network (DLNA), select it and press the blue button.':
        ' Na domovské obrazovce odebere vybranou dlaždici modré tlačítko. Složku nebo video z DLNA přidáte tak, že otevřete Síť (DLNA), vyberete je a stisknete modré tlačítko.',
    'Every input on your TV. Detected devices appear on Home.':'Všechny vstupy televize. Rozpoznaná zařízení jsou i na domovské obrazovce.',
    'Preview inputs. No source changes are sent to the TV.':'Ukázkové vstupy. Do televize se nic neposílá.',
    'The TV\'s own read-only information screen (CSM): software versions, panel hours and error codes. If it does not open, press 1 2 3 6 5 4 on the remote while watching TV.':
        'Informační obrazovka televize (CSM), ve které se nic nemění: verze softwaru, hodiny panelu a chybové kódy. Pokud se neotevře, stiskněte při sledování televize na ovladači 1 2 3 6 5 4.',
    'Open service information':'Otevřít servisní informace',
    'The files on the server are not touched.':'Soubory na serveru zůstanou beze změny.',
    'The app stays installed. You can add the tile again under Edit.':'Aplikace zůstane nainstalovaná. Dlaždici můžete znovu přidat přes Upravit.',
    'Remove from Home':'Odebrat z domovské obrazovky', 'Keep':'Ponechat',
    'Minutes until the TV switches off: ':'Minut do vypnutí televize: ',
    'The timer is off. Choose when the TV should switch off.':'Časovač je vypnutý. Vyberte, za jak dlouho se má televize vypnout.',
    'Switch the timer off':'Zrušit časovač', 'The sleep timer is off.':'Časovač vypnutí je zrušený.', 'Nothing to continue.':'Není v čem pokračovat.',
    // Notices
    'Shortcut removed. You can add it again from Network (DLNA).':'Zástupce byl odebrán. Znovu ho přidáte v Síti (DLNA).',
    'New shortcuts could not be loaded.':'Nové zástupce se nepodařilo načíst.',
    'Favourites could not be saved on this device.':'Oblíbené se nepodařilo uložit.',
    'The TV command could not be completed.':'Televize příkaz neprovedla.',
    'Preview only. This page is not the TV\'s default Home screen.':'Toto je jen náhled, ne domovská obrazovka televize.',
    'Preview only. No TV command was sent.':'Toto je jen náhled. Do televize se nic neposlalo.',
    'Stop time-shift playback on the TV before changing source.':'Před změnou zdroje ukončete na televizi posunuté přehrávání.',
    'The TV did not accept the source change.':'Televize změnu zdroje nepřijala.',
    'The TV did not return its sources.':'Televize nevrátila seznam zdrojů.',
    'This shortcut no longer exists.':'Tento zástupce už neexistuje.',
    'This app is not in the TV’s installed app list.':'Tato aplikace není mezi nainstalovanými.',
    'This app uses an unsupported launch method.':'Tuto aplikaci odsud nelze spustit.',
    // Media browser (dlna.js)
    'Add to Home':'Přidat domů', 'Added to Home: ':'Přidáno na domovskou obrazovku: ', 'Already on Home: ':'Na domovské obrazovce už je: ',
    'This item cannot be added to Home.':'Tuto položku nelze přidat.', 'Could not be saved.':'Nepodařilo se uložit.', 'Could not be added.':'Nepodařilo se přidat.',
    'Opening ':'Otevírám: ', 'Playing ':'Přehrávám: ', 'Continuing with ':'Pokračuji: ', 'Could not open ':'Nepodařilo se otevřít: ',
    'Server not found: ':'Server nenalezen: ', 'Not found: ':'Nenalezeno: ', 'Empty folder: ':'Prázdná složka: ',
    'No videos directly in this folder.':'Přímo v této složce nejsou žádná videa.'
}};
function HomeText(text) {
    var table = HomeTexts[HomeConfig.language];
    return table && Object.prototype.hasOwnProperty.call(table, text) ? table[text] : text;
}
/* Translates the fixed text of the page, once. */
function HomeTranslate(node) {
    for (var child = node.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) {
            var text = child.nodeValue.replace(/^\s+|\s+$/g, '');
            if (text) child.nodeValue = child.nodeValue.replace(text, function () {return HomeText(text);});
        } else if (child.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(child.tagName)) HomeTranslate(child);
    }
}
