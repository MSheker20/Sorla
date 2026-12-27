import { useLayoutEffect } from 'react'

export type Screen = 'display' | 'host' | 'play' | 'studio' | 'home'
export type ThemeName = 'paper' | 'ink' | 'system'

/**
 * Ekranın <html> özniteliklerini ayarlar: data-screen (display ölçeği, uygulama görünümü) ve data-theme.
 * `home`: oyun dışı herkese açık ekranlar (giriş sayfası, sürüm notları, katılım, lobi beklemesi).
 * Varsayılanlar DESIGN §3.1: display = Kâğıt, studio = kullanıcının seçimi (yoksa sistem), host = Mürekkep, play ve home = sistem.
 * Bileşen sökülünce index.html'deki başlangıca (`home`) döner; yükleme ekranı uygulamanın zeminini kullanır. Layout effect: sayfa geçişinin ilk karesi eski temayla çizilmesin.
 */
export function useScreenChrome(screen: Screen, theme: ThemeName): void {
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.screen = screen
    if (theme === 'system') {
      delete root.dataset.theme
    } else {
      root.dataset.theme = theme
    }
    return () => {
      root.dataset.screen = 'home'
      delete root.dataset.theme
    }
  }, [screen, theme])
}
