import {Composition, Folder} from 'remotion';
import {FPS, Promo, totalFrames} from './Promo';

const comp = (id: string, lang: 'tr' | 'en', w: number, h: number) => (
  <Composition id={id} component={Promo} durationInFrames={totalFrames(lang)} fps={FPS} width={w} height={h} defaultProps={{lang}} />
);

export const RemotionRoot = () => (
  <>
    <Folder name="Yatay">
      {comp('Sorla-TR', 'tr', 1920, 1080)}
      {comp('Sorla-EN', 'en', 1920, 1080)}
    </Folder>
    <Folder name="Dikey">
      {comp('Sorla-TR-Dikey', 'tr', 1080, 1920)}
      {comp('Sorla-EN-Dikey', 'en', 1080, 1920)}
    </Folder>
  </>
);
