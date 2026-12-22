/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { CSSSpringEasing } from 'spring-easing'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * index.css'teki `spring(kütle, sertlik, sönüm)` değerini derlemede CSS `linear()` yay eğrisine çevirir.
 * spring-easing yalnız burada çalışır; tarayıcıya inmez.
 */
function springTokens(): Plugin {
  return {
    name: 'sorla-spring-tokens',
    enforce: 'pre',
    transform(code, id) {
      if (!id.split('?')[0]?.endsWith('/src/index.css')) return null
      return code.replace(/spring\([\d., ]+\)/g, (easing) => `linear(${CSSSpringEasing({ easing })[0]})`)
    },
  }
}

// Geliştirmede /api ve /health istekleri Go API'ye iletilir; CORS gerekmez.
// Hedef: API_TARGET (tam adres) ya da API_PORT (yalnız port, varsayılan 8080).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = env.API_TARGET || `http://127.0.0.1:${env.API_PORT || '8080'}`
  return {
    plugins: [react(), springTokens(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    build: {
      // CSP `font-src 'self'` gömülü (data:) yazı tipini engeller; küçük woff2'ler de dosya kalır.
      assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    },
    server: {
      proxy: {
        '/api': { target, changeOrigin: true },
        '/health': { target, changeOrigin: true },
        '/uploads': { target, changeOrigin: true },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      css: { include: [/src\/themes\//] }, // stil paketleri testte metin olarak denetlenir
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/**/*.d.ts', 'src/main.tsx'],
        reporter: ['text-summary', 'text'],
      },
    },
  }
})
