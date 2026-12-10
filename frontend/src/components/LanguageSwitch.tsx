import { Fragment, type JSX } from "react";
import { useTranslation } from "react-i18next";

import { currentLanguage, setLanguage, SUPPORTED_LANGUAGES } from "@/i18n";

export function LanguageSwitch(): JSX.Element {
  const { t, i18n } = useTranslation();
  const active = currentLanguage(i18n);

  return (
    <div
      role="group"
      aria-label={t("language.switch_label")}
      className="flex items-center font-mono text-sm"
    >
      {SUPPORTED_LANGUAGES.map((lng, i) => (
        <Fragment key={lng}>
          {i > 0 && (
            <span aria-hidden="true" className="text-ink-muted">
              ·
            </span>
          )}
          <button
            type="button"
            lang={lng}
            aria-pressed={active === lng}
            onClick={() => void setLanguage(i18n, lng)}
            className="min-h-[44px] px-2 font-semibold text-ink-muted underline-offset-4 transition-colors duration-(--dur-fast) ease-(--ease-out) hover:text-ink aria-pressed:text-ink aria-pressed:underline"
          >
            {t(`language.name.${lng}`)}
          </button>
        </Fragment>
      ))}
    </div>
  );
}
