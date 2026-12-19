// node preview/build.mjs <새 HTML 경로> — 운영 Vite 설정과 환경변수를 사용하지 않는 오프라인 시안
import { readFile, writeFile } from "node:fs/promises";
import { build } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
import { fileURLToPath } from "node:url";

const destination = process.argv[2];
if (!destination?.endsWith(".html")) throw new Error("저장할 새 HTML 파일 경로가 필요해요.");
const root = fileURLToPath(new URL("../", import.meta.url));
const { output } = await build({
  root,
  configFile: false,
  publicDir: false,
  envFile: false,
  resolve: { alias: { "@": path.join(root, "src") } },
  plugins: [react()],
  build: {
    write: false,
    cssCodeSplit: false,
    rollupOptions: {
      input: path.join(root, "src/preview/main.tsx"),
      output: { format: "iife", inlineDynamicImports: true },
    },
  },
});
const template = await readFile(path.join(root, "preview/index.html"), "utf8");
const css = output.find((entry) => entry.fileName.endsWith(".css")).source;
let js = output.find((entry) => entry.type === "chunk").code;
for (const [image] of [...js.matchAll(/\/products\/[a-z0-9-]+\.jpg/g)]) {
  const data = await readFile(path.join(root, "public", image), "base64");
  js = js.replaceAll(image, "data:image/jpeg;base64," + data);
}
const html = template
  .replace("</head>", () => "<style>" + css + "</style></head>")
  .replace(
    /<script type="module".*?<\/script>/,
    () => "<script>" + js.replace(/<\/script/gi, "<\\/script") + "</script>",
  );
await writeFile(destination, html, { flag: "wx" });
