import { readFileSync } from "node:fs";
import path from "path";

import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";

const pkg = JSON.parse(
  readFileSync(path.resolve(__dirname, "package.json"), "utf-8")
) as { version: string };

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // 桌面/生产构建必须走同源 /api；VITE_API_BASE 只允许 Android 构建使用。
  if (mode !== "android" && env.VITE_API_BASE) {
    throw new Error(
      `桌面/生产构建禁止设置 VITE_API_BASE（当前值：${env.VITE_API_BASE}）。请检查 .env 或构建参数。`
    );
  }

  return {
    plugins: [
      react(),
      svgr({
        svgrOptions: {
          icon: true,
          exportType: "named",
          namedExport: "ReactComponent",
        },
      }),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
    },
    // Android 构建单独输出，避免覆盖桌面版的 dist/
    build: {
      outDir: mode === "android" ? "dist-android" : "dist",
    },
    server: {
      proxy: {
        "/api": {
          target: "http://localhost:3001",
          changeOrigin: true,
        },
      },
    },
  };
});
