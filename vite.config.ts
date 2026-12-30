import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages serves the site from https://<user>.github.io/threadfire/, so
  // built asset URLs need that prefix. The dev server is unaffected in practice
  // (it serves at http://localhost:5173/threadfire/).
  base: '/threadfire/',
});
