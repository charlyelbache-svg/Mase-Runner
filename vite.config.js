import { defineConfig } from 'vite';

export default defineConfig({
  // Copies assets/ contents (Running.fbx and Idle.fbx) into dist/ root.
  // This keeps the files local to the APK instead of downloading them at runtime.
  publicDir: 'assets',
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});
