import { createContext, use, type ReactNode } from 'react';
import type { UiLanguage } from '@shared/settings';
import { en } from './en';
import { ru, type Messages } from './ru';

const DICTIONARIES: Record<UiLanguage, Messages> = { ru, en };

interface LocaleValue {
  language: UiLanguage;
  t: Messages;
}

const LocaleContext = createContext<LocaleValue>({ language: 'ru', t: ru });

export function LocaleProvider(props: { language: UiLanguage; children: ReactNode }) {
  return (
    <LocaleContext value={{ language: props.language, t: DICTIONARIES[props.language] }}>
      {props.children}
    </LocaleContext>
  );
}

export function useLocale(): LocaleValue {
  return use(LocaleContext);
}

export function useT(): Messages {
  return use(LocaleContext).t;
}

/** Словарь вне React (тосты из сервисов): язык берётся из настроек при вызове. */
export function messagesFor(language: UiLanguage): Messages {
  return DICTIONARIES[language];
}
