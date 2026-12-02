<script setup>
import { computed, reactive, watch } from "vue";
import { getAddress, parseEther, ZeroAddress } from "ethers";
import { date, eth, governance, percent, same, short, states } from "../chain.mjs";
import { fundingAmount } from "../funding.mjs";
import Governance from "./Governance.vue";
import ProposalList from "./ProposalList.vue";

const props = defineProps({ project: Object, account: String, now: BigInt, disabled: Boolean });
const emit = defineEmits(["action"]);
const form = reactive({ contribution: "", purpose: "", amount: "", recipient: "", hours: "24", error: "" });
watch(() => props.project.address, () => Object.assign(form, { contribution: "", purpose: "", amount: "", recipient: "", hours: "24", error: "" }));
const creator = computed(() => same(props.project.creator, props.account));
const remaining = computed(() => props.project.info.target - props.project.total);
const contribution = computed(() => fundingAmount(form.contribution, remaining.value));
const risk = computed(()=>governance(props.project));
const budget = computed(() => [
  ["可用预算", props.project.available, "#3674ef"], ["预留预算", props.project.reserved, "#f3a647"],
  ["待领取拨款", props.project.payable, "#9472e6"], ["已拨资金", props.project.paid, "#11a780"],
  ["待领取退款", risk.value.unclaimed, "#7891ad"], ["退款尾差", risk.value.dust, "#bbc4d2"], ["已退资金", props.project.refunded, "#3fb8d1"],
]);
function action(method, args = []) { form.error = ""; emit("action", method, args); }
function contribute() {
  if (props.disabled || contribution.value.value === null) return;
  action("contribute", [{ value: contribution.value.value }]);
}
function propose() {
  try {
    const amount = parseEther(form.amount);
    const recipient = getAddress(form.recipient.trim());
    const hours = Number(form.hours);
    if (!form.purpose.trim() || amount <= 0n || amount > props.project.available) throw Error("请填写用途及不超过可用预算的正数金额。");
    if (recipient === ZeroAddress || same(recipient, props.project.address)) throw Error("请输入有效的收款地址。");
    if (!Number.isInteger(hours) || hours < 24 || hours > 168 || props.now + BigInt(hours * 3600) > props.project.info.usageDeadline) throw Error("表决期限应为 24–168 小时，且不能晚于资金使用截止。");
    action("createProposal", [form.purpose.trim(), amount, recipient, hours * 3600]);
  } catch (error) { form.error = error.message; }
}
</script>

<template>
  <section class="pagehead">
    <div><span class="badge" :class="'state-' + project.state">{{ states[project.state] }}</span><h1>{{ project.info.name }}</h1><p>{{ project.info.description }}</p></div>
    <span class="address" :title="project.address">{{ short(project.address) }}</span>
  </section>
  <div class="detail-grid">
    <section class="panel">
      <header class="split"><h2>筹资进度</h2><strong>{{ percent(project.total, project.info.target) }}</strong></header>
      <p class="number">{{ eth(project.total) }} <small>/ {{ eth(project.info.target) }} ETH</small></p>
      <div class="track"><span :style="{ width: percent(project.total, project.info.target) }"></span></div>
      <p v-if="project.state === 0" id="funding-remaining" aria-live="polite">剩余可筹 <strong>{{ eth(remaining) }} ETH</strong></p>
      <dl><dt>发起人</dt><dd :title="project.creator">{{ short(project.creator) }}</dd><dt>筹资截止</dt><dd>{{ date(project.info.fundingDeadline) }}</dd><dt>资金使用截止</dt><dd>{{ date(project.info.usageDeadline) }}</dd></dl>
      <form v-if="project.state === 0" class="actions" @submit.prevent="contribute">
        <input v-model="form.contribution" required inputmode="decimal" aria-label="出资金额"
          aria-describedby="funding-remaining funding-input-error" :aria-invalid="Boolean(contribution.error)"
          placeholder="输入 ETH 金额">
        <button type="button" :disabled="remaining === 0n" @click="form.contribution = eth(remaining)">填入剩余额度</button>
        <button class="primary" :disabled="disabled || contribution.value === null">出资</button>
      </form>
      <p v-if="project.state === 0" id="funding-input-error" class="error" role="status">{{ contribution.error }}</p>
      <div v-if="project.state === 1" class="actions">
        <button v-if="project.refund > 0n" class="primary" :disabled="disabled" @click="action('claimRefund')">领取失败退款</button>
        <button v-if="!project.logs.some(log => log.kind === 'FundingFinalized')" :disabled="disabled" @click="action('finalizeFunding')">记录筹资失败</button>
      </div>
    </section>
    <section class="panel">
      <h2>我的资金权益</h2>
      <dl><dt>原始出资额</dt><dd>{{ eth(project.original) }} ETH</dd><dt>投票权重（占总筹资）</dt><dd>{{ project.state >= 2 ? percent(project.original, project.total) : '—' }}</dd><dt>待领取拨款</dt><dd>{{ eth(project.payment) }} ETH</dd><dt>可领取退款</dt><dd>{{ eth(project.refund) }} ETH</dd></dl>
      <p class="muted" v-if="!account">连接钱包后查看账户权益。</p>
      <button v-if="project.state === 4 && project.refund > 0n" class="primary" :disabled="disabled" @click="action('claimRefund')">领取清算退款</button>
    </section>
  </div>
  <section class="panel budget" v-if="project.state !== 0">
    <header class="split"><h2>资金分布</h2><span class="muted">总筹资 {{ eth(project.total) }} ETH</span></header>
    <div class="track chart" aria-label="资金分布图">
      <span v-for="[label, value, color] in budget" :key="label" :title="label + ' ' + eth(value) + ' ETH'" :style="{ width: percent(value, project.total), background: color }"></span>
    </div>
    <div class="budget-items"><div v-for="[label, value, color] in budget" :key="label"><span><i :style="{ background: color }"></i>{{ label }}</span><strong>{{ eth(value) }} <small>ETH</small></strong></div></div>
    <p class="muted" v-if="project.state === 4">冻结退款总额 {{ eth(project.refundPool) }} ETH。未领取退款与 Wei 舍入尾差单独计算。</p>
    <details v-if="project.budgetHistory?.length">
      <summary>可用预算变化 · 最近 12 次链上变动</summary>
      <div class="research-result" v-for="row in project.budgetHistory.slice(-12)" :key="row.hash+row.index">
        <div class="split"><span>{{row.label}}</span><strong>{{eth(row.value)}} ETH</strong></div>
        <div class="track"><span :style="{width:percent(row.value,project.total)}"></span></div>
      </div>
    </details>
  </section>
  <section class="panel" v-if="project.state >= 2">
    <header class="split"><h2>项目清算</h2><span class="muted">{{ project.pending }} 笔申请待处理</span></header>
    <p v-if="project.state === 2">发起人可结束项目。进入清算后已提交的申请继续按原期限处理。</p>
    <p v-if="project.state === 3">完成所有申请的结算或撤销后，可以冻结剩余预算用于退款。</p>
    <p v-if="project.state === 4">清算已完成，已批准拨款与应得退款仍可领取。</p>
    <button v-if="project.state === 2 && creator" :disabled="disabled" @click="action('endProject')">发起项目结束</button>
    <button v-if="project.state === 3 && project.pending > 0n && !project.logs.some(log => log.kind === 'ProjectEnding')" :disabled="disabled" @click="action('endProject')">记录进入清算</button>
    <button v-if="project.state === 3 && project.pending === 0n" class="primary" :disabled="disabled" @click="action('finalizeProject')">完成清算</button>
  </section>
  <section v-if="project.state >= 2">
    <div class="sectionhead"><h2>拨款申请与表决</h2><p>赞成票权重和反对票权重均来自出资人的累计原始出资额。</p></div>
    <details v-if="project.state === 2 && creator" class="panel disclosure">
      <summary>提交拨款申请</summary>
      <form class="form" @submit.prevent="propose">
        <label>资金用途<input required v-model="form.purpose" maxlength="500"></label>
        <div class="fields">
          <label>申请金额（ETH）<input required v-model="form.amount" inputmode="decimal"></label>
          <label>表决时长（小时）<input required v-model="form.hours" type="number" min="24" max="168"></label>
        </div>
        <label>指定收款地址<input required v-model="form.recipient" placeholder="0x…"></label>
        <button class="primary" :disabled="disabled">提交拨款申请</button>
      </form>
    </details>
    <p v-if="form.error" class="error" role="alert">{{ form.error }}</p>
    <ProposalList :project="project" :account="account" :now="now" :disabled="disabled" @action="action" />
  </section>
  <p v-if="project.state < 2 && form.error" class="error" role="alert">{{ form.error }}</p>
  <Governance :project="project" :now="now" :disabled="disabled" @action="action" />
  <section class="panel history">
    <h2>链上事件与资金流水</h2>
    <div v-if="!project.logs?.length" class="empty">暂无项目事件。</div>
    <div class="event" v-for="log in project.logs" :key="log.hash + log.index">
      <strong>{{ log.name }}<template v-if="log.id !== undefined"> #{{ Number(log.id) + 1 }}</template></strong>
      <span v-if="log.detail || log.amount !== undefined">{{ [log.detail, log.amount === undefined ? '' : eth(log.amount) + ' ETH'].filter(Boolean).join(' · ') }}</span>
      <span :title="log.address">{{ short(log.address) }}</span><code :title="log.hash">区块 {{ log.block }} · {{ short(log.hash) }}</code>
    </div>
  </section>
</template>
