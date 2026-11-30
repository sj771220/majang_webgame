import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // 개발 중 /api는 로컬 서버(wrangler dev)로 넘겨 같은 출처로 만든다 (쿠키·Origin 설정이 단순해짐)
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
});
