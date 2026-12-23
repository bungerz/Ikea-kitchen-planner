import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  // Loaded late by the workshop: found up front so the dev server does not reload the page.
  optimizeDeps: { include: ['three/examples/jsm/environments/RoomEnvironment.js'] },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      // Only the app is shipped. The dev server also serves look.html and atelier.html (test pages)
      // and old.html (the previous app, built on request for its own browser checks).
      input: process.env.OLD_APP ? ['index.html', 'old.html'] : ['index.html'],
      output: {
        manualChunks(id) {
          if (id.includes('three-gpu-pathtracer') || id.includes('three-mesh-bvh')) {
            return 'pathtracer';
          }
          if (id.includes('node_modules/denoiser') || id.includes('node_modules/@tensorflow')) {
            return 'denoiser';
          }
          if (id.includes('node_modules/n8ao')) {
            return 'postfx';
          }
          if (id.includes('three/examples/jsm/loaders/GLTFLoader')) return 'gltf-loader';
          if (id.includes('node_modules/three')) {
            return 'three';
          }
        }
      }
    }
  }
});
