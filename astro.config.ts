import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import react from '@astrojs/react';

const site = 'https://tzb-loong.github.io/git-novel';
const base = '/git-novel';

type HastNode = {
  properties?: Record<string, unknown>;
  children?: HastNode[];
};

function rehypeBasePaths(prefix: string) {
  const norm = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  const rewrite = (node: HastNode) => {
    if (!node.properties) return;
    for (const key of ['href', 'src']) {
      const value = node.properties[key];
      if (typeof value !== 'string') continue;
      if (!value.startsWith('/') || value.startsWith('//')) continue;
      if (norm && !value.startsWith(`${norm}/`)) node.properties[key] = `${norm}${value}`;
    }
  };
  const walk = (node: HastNode) => {
    rewrite(node);
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  return () => (tree: HastNode) => walk(tree);
}

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => !page.includes('/draft/') && !page.includes('/resume/'),
      serialize(item) {
        item.lastmod = new Date().toISOString();
        return item;
      },
    }),
    react(),
  ],
  vite: {
    build: {
      rollupOptions: {
        output: {
          sanitizeFileName(name) {
            return name.replace(/[^a-zA-Z0-9_.-]/g, '_');
          },
        },
      },
    },
  },
  markdown: {
    rehypePlugins: [rehypeBasePaths(base)],
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      wrap: true,
    },
  },
});
