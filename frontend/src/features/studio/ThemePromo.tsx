import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'

import { studioText } from './errorText'
import { itemStyle, itemTheme, type GalleryItem } from './themeCatalog'
import { ColorDots } from './ThemeGallery'
import { ThemeStage } from './ThemeStage'
import { btnPrimary, btnSecondary, helpCls, labelCls } from './ui'

/** Tema tanıtım penceresi (DESIGN §5.4): sahneler, kısa açıklama ve temayı düzenleyicide açma. */
export function ThemePromo({ item: first, onClose, onEdit }: { item: GalleryItem; onClose: () => void; onEdit: (item: GalleryItem) => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [item, setItem] = useState(first)
  const style = itemStyle(item)
  const edit = item.kind === 'mine' ? t('theme.edit_short') : item.kind === 'sorla' ? t('theme.promo.customize') : t('theme.promo.add_logo')
  return (
    <Dialog title={item.kind === 'mine' ? item.theme.name : studioText(i18n, `theme.style_name.${style}`)} onClose={onClose} className="max-w-6xl">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <ThemeStage theme={itemTheme(item)} />
        <div className="flex flex-col gap-4">
          <p>{studioText(i18n, `theme.style_desc.${style}`)}</p>
          {item.kind === 'sorla' && (
            <div className="flex flex-col gap-1">
              <p className={labelCls}>{t('theme.promo.color', { name: studioText(i18n, `theme.color_name.${item.color.id}`) })}</p>
              <ColorDots
                value={item.color}
                onPick={(color) => {
                  setItem({ kind: 'sorla', color })
                }}
              />
            </div>
          )}
          {style !== 'stamp' && <p className={helpCls}>{t('theme.promo.locked')}</p>}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              data-autofocus=""
              className={btnPrimary}
              onClick={() => {
                onEdit(item)
              }}
            >
              {edit}
            </button>
            <button type="button" className={btnSecondary} onClick={onClose}>
              {t('common.close')}
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
