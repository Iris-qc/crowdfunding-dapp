import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const proxy = {
  "/rpc": {
    target: process.env.LOCAL_RPC || "http://127.0.0.1:8545",
    rewrite: () => "/",
    changeOrigin: true,
  },
};

// Compose 中前端静态文件提前构建，部署清单由链服务运行时写入。
function runtimeDeployment(directory) {
  return {
    name: "runtime-deployment",
    configurePreviewServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.url?.split("?")[0] !== "/deployment.json") return next();
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        try {
          response.end(await readFile(join(directory, "deployment.json")));
        } catch {
          response.statusCode = 503;
          response.end(JSON.stringify({ error: "本地链部署尚未就绪" }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [vue(), process.env.DAPP_DEPLOYMENT_DIR && runtimeDeployment(process.env.DAPP_DEPLOYMENT_DIR)],
  server: { proxy },
  preview: { proxy },
});
