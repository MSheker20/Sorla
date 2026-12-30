// Sunucudaki `deviceLabel` ile aynı tablo (backend/internal/services/admin_sessions.go); sıra önemlidir: Edge kendini
// Chrome, Chrome kendini Safari, Android kendini Linux olarak da tanıtır.
const BROWSERS = [
  ['Edg', 'Edge'],
  ['OPR/', 'Opera'],
  ['SamsungBrowser/', 'Samsung Internet'],
  ['Firefox/', 'Firefox'],
  ['FxiOS/', 'Firefox'],
  ['CriOS/', 'Chrome'],
  ['Chrome/', 'Chrome'],
  ['Safari/', 'Safari'],
] as const
const SYSTEMS = [
  ['iPhone', 'iPhone'],
  ['iPad', 'iPad'],
  ['Android', 'Android'],
  ['Windows', 'Windows'],
  ['CrOS', 'ChromeOS'],
  ['Macintosh', 'Mac'],
  ['Linux', 'Linux'],
] as const

/** Tarayıcı ve cihaz adı ("Chrome (Mac)"); sunucunun sakladığını kullanıcıya göstermek içindir. Tanınmazsa boştur. */
export function deviceName(ua: string): string {
  const find = (table: readonly (readonly [string, string])[]): string => table.find(([mark]) => ua.includes(mark))?.[1] ?? ''
  const browser = find(BROWSERS)
  const system = find(SYSTEMS)
  return browser !== '' && system !== '' ? `${browser} (${system})` : browser + system
}
