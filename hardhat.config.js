require("@nomicfoundation/hardhat-ethers");
const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");

subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD).setAction(async ({ solcVersion }) => ({
  compilerPath: require.resolve("solc/soljson.js"),
  isSolcJs: true,
  version: solcVersion,
  longVersion: require("solc").version(),
}));

module.exports = {
  solidity: { version: "0.8.28", settings: { optimizer: { enabled: true, runs: 200 } } },
  networks: {
    hardhat: {
      chainId: 31337,
      // 交互链定期产生区块，空闲时前端也能看到截止状态变化。
      mining: { auto: true, interval: process.argv[2] === "node" ? 5000 : 0 },
    },
    localhost: { url: process.env.LOCAL_RPC || "http://127.0.0.1:8545", chainId: 31337 },
  },
};
