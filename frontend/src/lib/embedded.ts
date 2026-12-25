/** Sayfa canlı demonun içinde mi (PC §9.8: host ve display'i yalnız kendi kökenimiz çerçeveleyebilir). */
export function isEmbedded(): boolean {
  return window.self !== window.top
}
