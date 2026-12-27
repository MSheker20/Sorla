import type {FC} from 'react';

export type Lang = 'tr' | 'en';

/** Her sahne metninin ortak alanları; geri kalanı sahneye özeldir. */
export type BaseText = {
  /** Seslendirme metni (scripts/voice.mjs bunu okur). */
  voice: string;
  /** Ses yokken sahne süresi (sn). */
  seconds: number;
};

export type SceneDef = {
  id: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  Component: FC<{t: any}>;
  text: Record<Lang, BaseText>;
};

export const defineScene = <T extends BaseText>(id: string, Component: FC<{t: T}>, text: Record<Lang, T>): SceneDef => ({id, Component, text});
