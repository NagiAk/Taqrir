"use client";

import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { useAuth } from "@/lib/auth";
import { setUiLang, type UiLang } from "@/lib/i18n";

const STORAGE_KEY = "taqrir.lang";
const LangContext = createContext<{
  lang: UiLang;
  setLang: (l: UiLang) => void;
}>({
  lang: "fr",
  setLang: () => {},
});

export const useLang = () => useContext(LangContext);

function apply(l: UiLang) {
  setUiLang(l);
  document.documentElement.lang = l;
  document.documentElement.dir = l === "ar" ? "rtl" : "ltr";
}

/**
 * The language chosen on this device wins; on a new device, the user's preferred language
 * (Arabic or Darija → Arabic interface). Changing it remounts the app so every t() re-reads it.
 */
export function LangProvider({ children }: { children: React.ReactNode }) {
  const { user, authFetch } = useAuth();
  const [lang, setLangState] = useState<UiLang>("fr");

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    const fromUser = user
      ? user.preferredLanguage === "ar" || user.preferredLanguage === "ary"
        ? "ar"
        : "fr"
      : null;
    const next: UiLang =
      saved === "ar" || saved === "fr" ? saved : (fromUser ?? "fr");
    apply(next);
    // Set after the first render, as the server renders French: no hydration mismatch.
    queueMicrotask(() => setLangState(next));
  }, [user]);

  const setLang = useCallback(
    (l: UiLang) => {
      localStorage.setItem(STORAGE_KEY, l);
      apply(l);
      setLangState(l);
      const pref = user?.preferredLanguage;
      const already =
        l === "ar"
          ? pref === "ar" || pref === "ary"
          : pref !== "ar" && pref !== "ary";
      if (user && !already)
        void authFetch("/auth/me", {
          method: "PATCH",
          body: { preferredLanguage: l },
        }).catch(() => {});
    },
    [user, authFetch],
  );

  return (
    <LangContext.Provider value={{ lang, setLang }}>
      <Fragment key={lang}>{children}</Fragment>
    </LangContext.Provider>
  );
}

export function LangSwitch({ className = "" }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "ar" ? "fr" : "ar")}
      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink/60 hover:bg-sand-100 hover:text-ink ${className}`}
      lang={lang === "ar" ? "fr" : "ar"}
    >
      {lang === "ar" ? "Français" : "العربية"}
    </button>
  );
}
