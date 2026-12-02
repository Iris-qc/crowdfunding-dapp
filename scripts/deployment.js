const fs = require("node:fs/promises");
const path = require("node:path");
const { ethers, artifacts } = require("hardhat");

const RELEASE = require("../package.json").version;
const deploymentFile = path.join(process.env.DAPP_DEPLOYMENT_DIR || path.join(__dirname, "../frontend/public"), "deployment.json");

async function load() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== 31337n) throw Error("部署脚本仅允许本地链 31337");
  try {
    const data = JSON.parse(await fs.readFile(deploymentFile, "utf8"));
    if (data.version !== RELEASE || data.chainId !== Number(network.chainId)) return null;
    const block = await ethers.provider.getBlock(data.block);
    if (block?.hash !== data.blockHash) return null;
    if (await ethers.provider.getCode(data.factory) === "0x") return null;
    return data;
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError)) throw error;
    return null;
  }
}

async function save(data) {
  await fs.mkdir(path.dirname(deploymentFile), { recursive: true });
  await fs.writeFile(deploymentFile + ".tmp", JSON.stringify(data, null, 2));
  await fs.rename(deploymentFile + ".tmp", deploymentFile);
}

async function deploy(fresh = false) {
  const data = await load();
  if (data && !fresh) return data;
  const factory = await ethers.deployContract("CrowdfundingFactory");
  const receipt = await factory.deploymentTransaction().wait();
  const deployment = {
    version: RELEASE,
    chainId: 31337,
    factory: await factory.getAddress(),
    block: receipt.blockNumber,
    blockHash: receipt.blockHash,
    factoryAbi: (await artifacts.readArtifact("CrowdfundingFactory")).abi,
    projectAbi: (await artifacts.readArtifact("Crowdfunding")).abi,
  };
  await save(deployment);
  return deployment;
}

module.exports = { deploy, load, save };
