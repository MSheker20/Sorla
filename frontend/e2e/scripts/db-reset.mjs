// Her e2e koşusunda test-db'yi (tmpfs) sıfırdan kurar: şema ve veri temizlenir.
// Yalnızca `test` profilindeki sorla-test-db'ye dokunur; geliştirme DB'sine (sorla-db) dokunmaz.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const run = (...args) => execFileSync('docker', ['compose', '--profile', 'test', ...args], { cwd: root, stdio: 'inherit' })

run('rm', '-sf', 'test-db')
run('up', '-d', '--wait', 'test-db')
