import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";

export default defineConfig({
  root: path.resolve(__dirname, "web"),
  plugins: [vue()],
  base: "./",
  build: {
    outDir: path.resolve(__dirname, "dist/web"),
    emptyOutDir: true,
    target: "es2022"
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3721",
        changeOrigin: true
      }
    }
  }
});
