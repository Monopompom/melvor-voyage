// Language installation for the 1.3.1 loader.
// The game keeps strings in the global lexical binding `loadedLangJson`, replaced
// wholesale by setLanguage() with the object returned from fetchLanguageJSON().
// We therefore (a) merge into the current object if it already exists and
// (b) wrap fetchLanguageJSON so the object *returned* for any later language
// change already carries our keys.

const SUPPORTED = ['en', 'de', 'fr', 'zh-CN', 'zh-TW', 'ja'];

export async function install(ctx, { mergeLang, overEnglish, quoteNamesFor }) {
  const read = async (lang) => {
    try {
      return await ctx.loadData(`languages/${lang}.json`);
    } catch (e) {
      console.error('[Voyage] Failed to load language file', lang, e);
      return {};
    }
  };
  // English underneath every translation, so a text added since it was translated never shows as a missing key.
  const load = async (lang) => {
    const en = await read('en');
    return lang !== 'en' && SUPPORTED.includes(lang) ? overEnglish(en, await read(lang)) : en;
  };

  // Japanese line breaks: the game keeps <html lang="en"> in every language, so the browser breaks Japanese anywhere
  // ("アップグレ|ード"). Marked "ja", the page breaks at phrases (word-break: auto-phrase in the stylesheet) and draws
  // kanji in their Japanese forms. Only while the game is in Japanese; the page's own value comes back after. Worker
  // Folks marks it too: if it loaded first and already set "ja", the page's own value is "en".
  const own = document.documentElement.getAttribute('lang');
  const pageLang = own && own !== 'ja' ? own : 'en';
  const markLang = (lang) => {
    try {
      const html = document.documentElement;
      html.dataset.voyLang = lang; // for the stylesheet's rules by language: the lang attribute says "en" in all but Japanese
      if (lang === 'ja') html.setAttribute('lang', 'ja');
      else if (html.getAttribute('lang') === 'ja') html.setAttribute('lang', pageLang);
    } catch {}
  };

  // Names the mod sets once on game objects (items, relics, shop entries, milestones) keep the language they were set
  // in: setLanguage() switches in place, without a reload. Each naming step registers here and runs again once the new
  // strings are in: setLanguage stores them, then calls updateUIForLanguageChange(), so the steps run first thing in
  // that call (a timer after fetchLanguageJSON can fire too early, while another mod's wrapper still awaits).
  const listeners = [];
  const relabel = () => {
    for (const fn of listeners) { try { fn(); } catch (e) { console.error('[Voyage] names not switched to the new language', e); } }
  };
  const original = globalThis.fetchLanguageJSON;
  if (typeof original === 'function') {
    globalThis.fetchLanguageJSON = async (lang) => {
      const json = await original(lang);
      markLang(lang);
      return mergeLang(json, await load(lang));
    };
  }
  const uiUpdate = globalThis.updateUIForLanguageChange;
  if (typeof uiUpdate === 'function') {
    globalThis.updateUIForLanguageChange = function (...args) {
      relabel();
      return uiUpdate.apply(this, args);
    };
  }

  // German and French: a place name with its own article goes in quotes after a preposition. Only the mod's own texts.
  const template = globalThis.templateLangString;
  if (typeof template === 'function' && typeof quoteNamesFor === 'function') {
    globalThis.templateLangString = function (id, vars, ...rest) {
      try {
        // eslint-disable-next-line no-undef
        const quote = typeof setLang === 'string' && typeof id === 'string' && id.startsWith('MOD_VOY_') ? quoteNamesFor(setLang) : undefined;
        if (quote !== undefined) vars = quote(getLangString(id), vars);
      } catch {}
      return template.call(this, id, vars, ...rest);
    };
  }

  // eslint-disable-next-line no-undef
  if (typeof loadedLangJson !== 'undefined' && loadedLangJson) {
    // eslint-disable-next-line no-undef
    const current = typeof setLang === 'string' ? setLang : 'en';
    // eslint-disable-next-line no-undef
    mergeLang(loadedLangJson, await load(current));
    markLang(current);
  }
  /** Runs `fn` now and again after every language switch. */
  return { onLanguage(fn) { listeners.push(fn); try { fn(); } catch (e) { console.error('[Voyage] names not set', e); } } };
}
