import type { JSX } from "react";
import { useTranslation } from "react-i18next";

import type { DisplayState } from "@/api/types";
import { Wordmark } from "@/components/Wordmark";
import { themeLogoUrl } from "@/lib/theme";

import { formatNumber } from "./format";

/** Soru geçişi kartı: şerit süpürür, logo + soru numarası damgalanır, ikinci şerit soruyu açar. Dekoratiftir. */
export function QuestionIntro({ state }: { state: DisplayState }): JSX.Element {
  const { t, i18n } = useTranslation("display");
  const ordinal = state.question?.ordinal ?? state.session?.ordinal ?? 0;
  const total = state.question?.total ?? state.session?.total_questions ?? 0;
  const logo = themeLogoUrl(state.theme);
  return (
    <div
      aria-hidden="true"
      data-testid="question-intro"
      className="fixed inset-0 z-(--z-overlay) overflow-hidden"
    >
      <div className="d-intro-track absolute inset-y-0 left-0 w-screen">
        <span className="absolute inset-y-0 left-[-60vw] w-[60vw] bg-accent" />
        <span className="absolute inset-y-0 left-full w-[60vw] bg-accent" />
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-paper text-ink">
          {/* Okul logosu varsa o, yoksa Sorla (DESIGN §9.3). */}
          {logo === null ? (
            <Wordmark className="text-[7rem]" />
          ) : (
            <img
              src={logo}
              alt=""
              className="h-[9rem] max-w-[40rem] object-contain"
            />
          )}
          <p className="mt-6 font-mono text-d-title leading-none font-semibold tracking-[0.1em] text-ink-muted uppercase">
            {t("intro.question")}
          </p>
          <span className="d-intro-num relative font-mono text-[20rem] leading-[0.85] font-semibold tabular-nums">
            {formatNumber(ordinal, i18n.language)}
          </span>
          <p className="font-mono text-d-title leading-none font-semibold text-ink-muted tabular-nums">
            {t("intro.of", { total: formatNumber(total, i18n.language) })}
          </p>
        </div>
      </div>
    </div>
  );
}
