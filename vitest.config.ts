import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // 서버 기능(Deno)의 npm: 주소를 설치된 꾸러미로 (src/lib/claudeClient.test.ts)
      "npm:@anthropic-ai/sdk@1.15.0": "@anthropic-ai/sdk",
      "npm:@supabase/supabase-js@2": "@supabase/supabase-js",
    },
  },
});
