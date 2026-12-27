import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

/** Sert les curseurs et icônes de Blockly depuis le site, au lieu des serveurs de Google. */
function mediasBlockly(): Plugin {
  const dossier = path.join(path.dirname(createRequire(import.meta.url).resolve('blockly')), 'media');
  const utiles = readdirSync(dossier).filter((n) => /\.(svg|cur|gif|png)$/.test(n));
  const TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.cur': 'image/x-icon', '.gif': 'image/gif', '.png': 'image/png' };
  return {
    name: 'medias-blockly',
    configureServer(serveur) {
      serveur.middlewares.use('/blockly/', (demande, reponse, suite) => {
        const nom = path.basename((demande.url ?? '').split('?')[0]!);
        if (!utiles.includes(nom)) return suite();
        reponse.setHeader('content-type', TYPES[path.extname(nom)]!);
        reponse.end(readFileSync(path.join(dossier, nom)));
      });
    },
    generateBundle() {
      for (const nom of utiles) this.emitFile({ type: 'asset', fileName: `blockly/${nom}`, source: readFileSync(path.join(dossier, nom)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), mediasBlockly()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:3010' },
  },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1200,
  },
});
