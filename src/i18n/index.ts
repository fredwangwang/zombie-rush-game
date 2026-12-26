import type { Lang } from '../storage';
import { en } from './en';
import { zh, type TranslationKey } from './zh';

export type { TranslationKey } from './zh';

let currentLang: Lang = 'zh';
const listeners = new Set<() => void>();

export function setLang(lang: Lang): void {
  if (currentLang === lang) return;
  currentLang = lang;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }
  for (const fn of listeners) fn();
}

export function getLang(): Lang {
  return currentLang;
}

export function onLangChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function t(key: TranslationKey, vars?: Record<string, string | number>): string {
  const dict = currentLang === 'zh' ? zh : en;
  let str: string = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v));
    }
  }
  return str;
}
