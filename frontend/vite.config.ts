import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  server: {
    port: 5173,
    proxy: {
      // Forward all /api/* calls to FastAPI backend during local development
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});