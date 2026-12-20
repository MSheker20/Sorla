import {defineScene, type SceneDef} from './types';
import {Intro} from './01-intro/Scene';
import introTr from './01-intro/tr.json';
import introEn from './01-intro/en.json';
import {Screens} from './02-screens/Scene';
import screensTr from './02-screens/tr.json';
import screensEn from './02-screens/en.json';
import {Join} from './03-join/Scene';
import joinTr from './03-join/tr.json';
import joinEn from './03-join/en.json';
import {Questions} from './04-questions/Scene';
import questionsTr from './04-questions/tr.json';
import questionsEn from './04-questions/en.json';
import {Themes} from './05-themes/Scene';
import themesTr from './05-themes/tr.json';
import themesEn from './05-themes/en.json';
import {Competition} from './06-competition/Scene';
import competitionTr from './06-competition/tr.json';
import competitionEn from './06-competition/en.json';
import {Host} from './07-host/Scene';
import hostTr from './07-host/tr.json';
import hostEn from './07-host/en.json';
import {ThisOrThat} from './08-this-or-that/Scene';
import totTr from './08-this-or-that/tr.json';
import totEn from './08-this-or-that/en.json';
import {Summary} from './09-summary/Scene';
import summaryTr from './09-summary/tr.json';
import summaryEn from './09-summary/en.json';
import {Data} from './10-data/Scene';
import dataTr from './10-data/tr.json';
import dataEn from './10-data/en.json';
import {Outro} from './11-outro/Scene';
import outroTr from './11-outro/tr.json';
import outroEn from './11-outro/en.json';

/**
 * Videonun sahne sırası. Yeni özellik = yeni klasör (Scene.tsx + tr.json + en.json) + buraya bir satır.
 * id, ses dosyasının adıdır (public/voice/<dil>/<id>.mp3); klasör adıyla aynı tutulur.
 */
export const SCENES: SceneDef[] = [
  defineScene('01-intro', Intro, {tr: introTr, en: introEn}),
  defineScene('02-screens', Screens, {tr: screensTr, en: screensEn}),
  defineScene('03-join', Join, {tr: joinTr, en: joinEn}),
  defineScene('04-questions', Questions, {tr: questionsTr, en: questionsEn}),
  defineScene('05-themes', Themes, {tr: themesTr, en: themesEn}),
  defineScene('06-competition', Competition, {tr: competitionTr, en: competitionEn}),
  defineScene('07-host', Host, {tr: hostTr, en: hostEn}),
  defineScene('08-this-or-that', ThisOrThat, {tr: totTr, en: totEn}),
  defineScene('09-summary', Summary, {tr: summaryTr, en: summaryEn}),
  defineScene('10-data', Data, {tr: dataTr, en: dataEn}),
  defineScene('11-outro', Outro, {tr: outroTr, en: outroEn}),
];

/** Ana (kısa) kesim: ~55 sn. Ayrıntı kesimi SCENES'in tamamıdır. */
const MAIN = ['01-intro', '02-screens', '03-join', '04-questions', '08-this-or-that', '09-summary', '11-outro'];

export type Cut = 'main' | 'full';
export const scenesFor = (cut: Cut) => (cut === 'full' ? SCENES : SCENES.filter((s) => MAIN.includes(s.id)));
