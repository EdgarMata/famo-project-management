import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const backendProxyTarget =
    env.VITE_BACKEND_PROXY_TARGET?.trim() || 'http://127.0.0.1:8000';

  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api/system': {
          target: backendProxyTarget,
          changeOrigin: true,
          rewrite: (path) => {
            const rewritten = path.replace(/^\/api\/system/, '');
            return rewritten.length > 0 ? rewritten : '/';
          },
        },
        '/api/v1': {
          target: backendProxyTarget,
          changeOrigin: true,
        },
      },
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: ['./src/tests/setup.ts'],
      css: false,
    },
  };
});
