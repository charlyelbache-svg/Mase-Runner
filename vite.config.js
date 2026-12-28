import { defineConfig } from 'vite';

export default defineConfig({
  // Copies assets/ contents (FBX models and texture PNGs) into dist/ root.
  // This keeps the files local to the APK instead of downloading them at runtime.
  publicDir: 'assets',
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});
