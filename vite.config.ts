import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// GitHub Pages 项目站点部署在 https://<user>.github.io/glb/ 子路径下，
// 因此生产构建的 base 必须为 /glb/；本地开发与测试仍从根路径 / 提供服务。
const GITHUB_PAGES_BASE = '/glb/';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? GITHUB_PAGES_BASE : '/',
  plugins: [react()],
  server: {
    port: 5199,
    strictPort: true,
  },
  preview: {
    port: 4174,
    strictPort: true,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
