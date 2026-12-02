const fs = require("node:fs/promises");
const path = require("node:path");
const frontend = process.argv.includes("--frontend");
const origin = "http://127.0.0.1:5173";
const url = frontend ? origin + "/rpc" : process.env.LOCAL_RPC || "http://127.0.0.1:8545";
const directory = process.env.DAPP_DEPLOYMENT_DIR || path.join(__dirname, "../frontend/public");
const release = require("../package.json").version;

async function rpc(method, params = []) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(1500),
  });
  if (!response.ok) throw Error("RPC 不可用");
  const data = await response.json();
  if (data.error) throw Error(data.error.message);
  return data.result;
}

async function check() {
  if (await rpc("eth_chainId") !== "0x7a69") throw Error("链 ID 不匹配");
  if (process.argv.includes("--rpc-only")) return;
  let manifest;
  if (frontend) {
    const [page, response] = await Promise.all([
      fetch(origin, { signal: AbortSignal.timeout(1500) }),
      fetch(origin + "/deployment.json", { signal: AbortSignal.timeout(1500) }),
    ]);
    if (!page.ok || !(await page.text()).includes('<div id="app">') || !response.ok) throw Error("前端未就绪");
    manifest = await response.json();
  } else {
    manifest = JSON.parse(await fs.readFile(path.join(directory, "deployment.json")));
  }
  if (manifest.version !== release || manifest.chainId !== 31337 || !manifest.demo?.active || !manifest.factoryAbi?.length || !manifest.projectAbi?.length) {
    throw Error("演示尚未初始化");
  }
  const [block, ...codes] = await Promise.all([
    rpc("eth_getBlockByNumber", ["0x" + manifest.block.toString(16), false]),
    ...[manifest.factory, ...Object.values(manifest.demo)].map(address => rpc("eth_getCode", [address, "latest"])),
  ]);
  if (block?.hash !== manifest.blockHash || codes.some(code => !code || code === "0x")) throw Error("部署清单和链状态不一致");
}
check().catch(error => { console.error(error.message); process.exitCode = 1; });
