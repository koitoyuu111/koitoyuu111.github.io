import {defineConfig} from 'astro/config'
import sitemap from '@astrojs/sitemap'
import svelte from '@astrojs/svelte'
import {markdown, codeIntegration} from './src/plugins/articles.mjs'

export default defineConfig({
  site: 'https://koitoyuu111.github.io',
  trailingSlash: 'always',
  redirects: {'/rack/':'/','/apps/':'/works/','/donate/':'/about-privacy/'},
  integrations: [svelte(), sitemap(), codeIntegration],
  markdown,
  vite: {
    server: {watch: {ignored:['**/项目方案/**','**/.tmp/**']}}, build:{chunkSizeWarningLimit:1100} }
})
