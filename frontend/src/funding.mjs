import { formatEther, parseEther } from "ethers";

export function fundingAmount(input, remaining) {
  if (!input.trim()) return { error: "", value: null };
  let value;
  try {
    value = parseEther(input.trim());
  } catch {
    return { error: "请输入有效的 ETH 金额，最多 18 位小数。", value: null };
  }
  if (value <= 0n) return { error: "出资金额须大于零。", value: null };
  if (value > remaining) return { error: `金额超过剩余可筹额度（${formatEther(remaining)} ETH）。`, value: null };
  return { error: "", value };
}

export async function readFundingSnapshot(contract, provider) {
  const blockTag = await provider.getBlockNumber();
  const at = { blockTag };
  const [info, total, state] = await Promise.all([
    contract.projectInfo(at), contract.totalRaised(at), contract.state(at),
  ]);
  return { remaining: info.target - total, state };
}

export function fundingLimitMessage({ remaining, state }, amount, changed = false) {
  if (remaining === 0n) return changed ? "其他用户已抢先出资，项目已筹满。剩余可筹 0 ETH。" : "项目已筹满，剩余可筹 0 ETH。";
  if (state !== 0n) return "项目当前已停止接受出资，请查看最新筹资状态。";
  if (amount <= remaining) return "";
  const limit = `剩余可筹 ${formatEther(remaining)} ETH，请调整金额后重试。`;
  return (changed ? "其他用户已抢先出资，额度已更新。" : "金额超过当前可筹额度。") + limit;
}

export function fundingRaceMessage(before, current, amount) {
  if (current.remaining >= before.remaining || (current.remaining > 0n && current.state !== 0n)) return "";
  return fundingLimitMessage(current, amount, true);
}
