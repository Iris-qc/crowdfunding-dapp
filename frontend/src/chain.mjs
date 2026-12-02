import { BrowserProvider, Contract, JsonRpcProvider, formatEther } from "ethers";

export const states = ["筹资中", "筹资失败", "资金治理中", "清算中", "已关闭"];
export const rpc = new JsonRpcProvider(location.origin + "/rpc", 31337, { staticNetwork: true, cacheTimeout: -1 });
export const short = address => address ? address.slice(0, 6) + "…" + address.slice(-4) : "—";
export const same = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
export const eth = value => formatEther(value ?? 0n).replace(/\.0$/, "");
export const percent = (part, total) => {
  const bps = total ? part * 10000n / total : 0n;
  return (Number(bps) / 100).toFixed(2).replace(/\.?0+$/, "") + "%";
};
export const date = timestamp => new Date(Number(timestamp) * 1000).toLocaleString("zh-CN", { hour12: false });

export const labels = {
  Contributed: "收到出资", FundingFinalized: "筹资结果确认", ProposalCreated: "创建拨款申请",
  Voted: "出资人投票", ProposalCancelled: "撤销拨款申请", ProposalSettled: "拨款审批结算",
  PaymentClaimed: "收款人领取拨款", ProjectEnding: "进入清算", ProjectClosed: "项目清算完成",
  RefundClaimed: "出资人领取退款", TerminationCreated: "发起终止提案",
  TerminationVoted: "终止投票", TerminationSettled: "终止提案结算",
};

export function statusText(item, now) {
  return [
    now >= item.deadline ? "已到期 · 待结算" : "表决中",
    item.paid ? "已实际拨款" : "审批通过 · 待领取",
    "表决未通过", "已撤销",
  ][item.decision];
}

export function errorText(error, iface) {
  if (error?.code === "ACTION_REJECTED" || error?.code === 4001 || error?.info?.error?.code === 4001) return "你已拒绝本次钱包请求。";
  const data = error?.data ?? error?.info?.error?.data;
  let decoded = error?.revert;
  if (!decoded) {
    try { decoded = iface?.parseError(typeof data === "string" ? data : data?.data); } catch { /* RPC 有时只返回文本 */ }
  }
  if (decoded?.name === "FundingCap") return `出资超过上限，剩余可筹 ${eth(decoded.args[0])} ETH。`;
  if (decoded?.name === "InsufficientBudget") return `预算不足，当前可用 ${eth(decoded.args[0])} ETH。`;
  const translations = {
    InvalidParameters: "项目或申请参数不合法。", WrongState: "当前状态不允许此操作，请刷新后检查。",
    Unauthorized: "当前账户没有此操作权限。", AlreadyVoted: "此账户已完成投票。",
    DeadlineViolation: "时间条件不符合要求，请检查链上截止时间。",
    PendingProposals: "还有待处理的拨款申请。", NothingToClaim: "当前没有可领取资金。",
    TerminationPending: "已有终止提案尚未结算。",
    TerminationCooldown: "终止提案仍处于冷却期。",
    TransferFailed: "收款地址未能接收 ETH，资金账目已回滚。",
  };
  return translations[decoded?.name] || error?.shortMessage || error?.message || "操作失败。";
}

export async function connectWallet(request = false) {
  if (!window.ethereum) {
    if (request) throw Error("请在浏览器安装并启用 MetaMask。");
    return { account: "", chain: "" };
  }
  const accounts = await window.ethereum.request({ method: request ? "eth_requestAccounts" : "eth_accounts" });
  return { account: accounts[0] || "", chain: await window.ethereum.request({ method: "eth_chainId" }) };
}

export async function switchNetwork() {
  if (!window.ethereum) throw Error("请先安装 MetaMask。");
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x7a69" }] });
  } catch (error) {
    if ((error.code ?? error.data?.originalError?.code) !== 4902 && error.data?.originalError?.code !== 4902) throw error;
    await window.ethereum.request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: "0x7a69", chainName: "Hardhat Local", nativeCurrency: { name: "测试 Ether", symbol: "ETH", decimals: 18 }, rpcUrls: [import.meta.env?.VITE_WALLET_RPC || `http://${location.hostname}:8545`] }],
    });
  }
}

export async function signer(demoAccount = "") {
  if (demoAccount) {
    if (!(await demoAccounts()).some(a => same(a, demoAccount))) throw Error("未知教学账户。");
    return rpc.getSigner(demoAccount);
  }
  const provider = new BrowserProvider(window.ethereum);
  if ((await provider.getNetwork()).chainId !== 31337n) throw Error("请切换到本地链 31337。");
  return provider.getSigner();
}

export async function readDeployment() {
  const response = await fetch(new URL("/deployment.json", location.origin), { cache: "no-store" });
  if (!response.ok || !response.headers.get("content-type")?.includes("json")) throw Error("尚未部署合约，请先运行 npm run demo 或 npm run deploy。");
  const config = await response.json();
  if (config.version !== "3.0.0") throw Error("本地链仍使用旧版部署，请运行 npm run demo。");
  const network = await rpc.send("eth_chainId", []);
  const block = await rpc.getBlock(config.block);
  if (Number(network) !== config.chainId || block?.hash !== config.blockHash || await rpc.getCode(config.factory) === "0x") {
    throw Error("本地链已重置或 RPC 不匹配，请重新部署合约。");
  }
  return config;
}

export async function readProject(address, config, account, block, expanded, personal) {
  const contract = new Contract(address, config.projectAbi, rpc);
  const at = { blockTag: block.number };
  const [info, creator, state, total, original, refund, payment] = await Promise.all([
    contract.projectInfo(at), contract.creator(at), contract.state(at), contract.totalRaised(at),
    account ? contract.contribution(account, at) : 0n,
    account ? contract.claimableRefund(account, at) : 0n,
    account ? contract.claimablePayment(account, at) : 0n,
  ]);
  const project = { address, contract, info, creator, state: Number(state), total, original, refund, payment };
  if (!expanded && !(personal && account && (original || payment || same(account, creator)))) return project;
  const [available, reserved, payable, paid, remainingRefund, refunded, refundPool, pending, count] = await Promise.all([
    contract.availableBudget(at), contract.reservedBudget(at), contract.payableBudget(at), contract.paidBudget(at),
    contract.remainingRefundBudget(at), contract.refunded(at), contract.refundPool(at), contract.pendingCount(at),
    contract.proposalCount(at),
  ]);
  Object.assign(project, { available, reserved, payable, paid, remainingRefund, refunded, refundPool, pending });
  project.proposals = [];
  for (let start = 0; start < Number(count); start += 20) {
    const ids = Array.from({ length: Math.min(20, Number(count) - start) }, (_, offset) => start + offset);
    project.proposals.push(...await Promise.all(ids.map(async id => {
      const [item, thresholds, ballot] = await Promise.all([
        contract.proposal(id, at), contract.thresholds(id, at), account ? contract.ballot(id, account, at) : 0n,
      ]);
      return { id, item, thresholds, ballot };
    })));
  }
  if (expanded) {
    const [logs, exitCount, activeTermination, nextTerminationAt, actualBalance] = await Promise.all([
      contract.queryFilter("*", config.block, block.number), contract.terminationCount(at),
      contract.activeTermination(at), contract.nextTerminationAt(at), rpc.getBalance(address, block.number),
    ]);
    const weights = new Map();
    for (const log of logs) if (log.eventName === "Contributed") {
      const contributor = log.args.contributor;
      weights.set(contributor, (weights.get(contributor) ?? 0n) + log.args.amount);
    }
    project.contributors = [...weights].map(([address,weight]) => ({address,weight}));
    project.actualBalance = actualBalance;
    project.activeTermination = activeTermination;
    project.nextTerminationAt = nextTerminationAt;
    project.terminations = [];
    const exitIds = [...new Set([...(activeTermination ? [activeTermination - 1n] : []),
      ...Array.from({length:Math.min(Number(exitCount),10)}, (_,i)=>exitCount-1n-BigInt(i))])];
    project.terminations = await Promise.all(exitIds.map(async id => ({
      id, item: await contract.termination(id,at),
      ballot: account ? await contract.terminationBallot(id,account,at) : 0n,
    })));
    const histories = new Map();
    project.budgetHistory = [];
    let availableAt = 0n;
    for (const log of logs) {
      if (["ProposalCreated","ProposalSettled","PaymentClaimed"].includes(log.eventName)) {
        const key=Number(log.args.id);
        if (!histories.has(key)) histories.set(key,[]);
        histories.get(key).push({name:labels[log.eventName],hash:log.transactionHash});
      }
      let change = 0n;
      if (log.eventName === "FundingFinalized" && log.args.successful) change = log.args.raised;
      if (log.eventName === "ProposalCreated") change = -log.args.amount;
      if (log.eventName === "ProposalCancelled" || (log.eventName === "ProposalSettled" && !log.args.approved))
        change = log.args.amount;
      if (log.eventName === "ProjectClosed") change = -availableAt;
      if (change !== 0n) {
        availableAt += change;
        project.budgetHistory.push({value:availableAt, label:labels[log.eventName], hash:log.transactionHash, index:log.index});
      }
    }
    for (const row of project.proposals) row.history = histories.get(row.id) ?? [];
    project.logs = logs.reverse().map(log => {
      const amount = log.args?.amount ?? log.args?.refundPool;
      const address = log.args?.contributor ?? log.args?.recipient ?? log.args?.voter ?? log.args?.proposer;
      const details = {
        FundingFinalized: () => log.args.successful ? "筹资成功" : "筹资失败",
        ProposalSettled: () => log.args.approved ? "表决通过" : "表决未通过",
        Voted: () => `投${log.args.support ? "赞成" : "反对"} · 原始出资权重 ${eth(log.args.weight)} ETH`,
      };
      const detail = details[log.eventName]?.();
      return { kind: log.eventName, name: labels[log.eventName] || log.eventName, detail, amount, address, id: log.args?.id, hash: log.transactionHash, block: log.blockNumber, index: log.index };
    });
  }
  return project;
}

export function governance(project) {
  const total = project.total;
  const entries = [...(project.contributors ?? [])].sort((a, b) => a.weight > b.weight ? -1 : a.weight < b.weight ? 1 : 0);
  const top = entries[0]?.weight ?? 0n;
  const terms = project.info.terms;
  const qualifies = (yes, no) => {
    const turnout = yes + no;
    return turnout * 10000n >= total * terms.participation &&
      yes * 10000n > turnout * terms.majority && yes * 10000n >= total * terms.absoluteYes;
  };
  const sumSquares = entries.reduce((result, { weight }) => result + weight * weight, 0n);
  const hhi = total ? Number(sumSquares * 1000000n / (total * total)) / 1000000 : 0;
  const refundTotal = project.state === 4 && total ? entries.reduce((sum, r) => sum + r.weight * project.refundPool / total, 0n) : 0n;
  const dust = project.state === 4 ? project.refundPool - refundTotal : 0n;
  const unclaimed = project.state === 4 ? refundTotal - project.refunded : project.remainingRefund;
  const held = project.state === 0 ? total
    : project.available + project.reserved + project.payable + unclaimed + dust;
  const book = held + project.paid + project.refunded;
  return { entries, top, hhi, independent: Boolean(top && qualifies(top,0n)),
    vetoByAbstention: Boolean(top && !qualifies(total-top,0n)),
    vetoByOpposition: Boolean(top && !qualifies(total-top,top)),
    canBlockExit: Boolean(top && (total-top)*3n < total*2n),
    dust, unclaimed, held, book, solvent: project.actualBalance >= held };
}

export const demoAllowed = () => import.meta.env?.VITE_LOCAL_DEMO === "1" &&
  ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);

export async function demoAccounts() {
  if (!demoAllowed() || (await rpc.send("eth_chainId", [])) !== "0x7a69" ||
      !/Hardhat/i.test(await rpc.send("web3_clientVersion", []))) throw Error("教学模式仅限已显式启用的本机 Hardhat。");
  return rpc.send("eth_accounts", []);
}
