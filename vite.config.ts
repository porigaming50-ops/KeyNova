import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

interface LocalFirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

function getLocalFirebaseDefineFallback(): Record<string, string> {
  // On Netlify / CI, VITE_FIREBASE_API_KEY is supplied via environment variables.
  if (process.env.VITE_FIREBASE_API_KEY?.trim()) {
    return {};
  }

  // Local AI Studio preview fallback (firebase-applet-config.json is gitignored).
  const localConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(localConfigPath)) {
    return {};
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(localConfigPath, 'utf8')) as LocalFirebaseAppletConfig;
    const defines: Record<string, string> = {};
    if (parsed.apiKey && !process.env.VITE_FIREBASE_API_KEY) {
      defines['import.meta.env.VITE_FIREBASE_API_KEY'] = JSON.stringify(parsed.apiKey);
    }
    if (parsed.authDomain && !process.env.VITE_FIREBASE_AUTH_DOMAIN) {
      defines['import.meta.env.VITE_FIREBASE_AUTH_DOMAIN'] = JSON.stringify(parsed.authDomain);
    }
    if (parsed.projectId && !process.env.VITE_FIREBASE_PROJECT_ID) {
      defines['import.meta.env.VITE_FIREBASE_PROJECT_ID'] = JSON.stringify(parsed.projectId);
    }
    if (parsed.storageBucket && !process.env.VITE_FIREBASE_STORAGE_BUCKET) {
      defines['import.meta.env.VITE_FIREBASE_STORAGE_BUCKET'] = JSON.stringify(parsed.storageBucket);
    }
    if (parsed.messagingSenderId && !process.env.VITE_FIREBASE_MESSAGING_SENDER_ID) {
      defines['import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID'] = JSON.stringify(parsed.messagingSenderId);
    }
    if (parsed.appId && !process.env.VITE_FIREBASE_APP_ID) {
      defines['import.meta.env.VITE_FIREBASE_APP_ID'] = JSON.stringify(parsed.appId);
    }
    if (parsed.firestoreDatabaseId && !process.env.VITE_FIREBASE_DATABASE_ID) {
      defines['import.meta.env.VITE_FIREBASE_DATABASE_ID'] = JSON.stringify(parsed.firestoreDatabaseId);
    }
    return defines;
  } catch {
    return {};
  }
}

export default defineConfig(() => {
  return {
    define: getLocalFirebaseDefineFallback(),
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
