import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react()],
    server: {
      port: 5174,
      strictPort: true,
      proxy: env.DEV_API_PROXY
        ? {
            "/api": {
              target: env.DEV_API_PROXY,
              changeOrigin: true,
              secure: true,
            },
            "/oauth2": {
              target: env.DEV_API_PROXY,
              changeOrigin: true,
              secure: true,
            },
            "/login": {
              target: env.DEV_API_PROXY,
              changeOrigin: true,
              secure: true,
            },
          }
        : undefined,
    },
  };
});
