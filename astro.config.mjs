import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://amirassyl.dev',
  // /privacy/ is for Google's sign-in screen only, so it stays out of the sitemap.
  integrations: [sitemap({ filter: (page) => !page.endsWith('/privacy/') })],
  markdown: { shikiConfig: { theme: 'github-dark-dimmed' } },
});
