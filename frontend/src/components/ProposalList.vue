<script setup>
import { computed } from "vue";
import { date, eth, percent, same, short, statusText } from "../chain.mjs";

const props = defineProps({ project: Object, account: String, now: BigInt, disabled: Boolean });
const emit = defineEmits(["action"]);
const rows = computed(() => props.project.proposals);
const bps = value => (Number(value) / 100) + "%";
function remaining(deadline) {
  const seconds = deadline - props.now;
  if (seconds <= 0n) return "已到期";
  const hours = seconds / 3600n;
  const minutes = seconds % 3600n / 60n;
  return `${hours} 小时 ${minutes} 分钟`;
}
function requirements(item, checks) {
  const turnout = item.yesWeight + item.noWeight;
  const terms = props.project.info.terms;
  return [
    ["最低表决参与率", percent(turnout, props.project.total), "≥ " + bps(terms.participation), checks[0]],
    ["参与者赞成率", turnout ? percent(item.yesWeight, turnout) : "—", "> " + bps(terms.majority), checks[1]],
    ["最低绝对赞成率", percent(item.yesWeight, props.project.total), "≥ " + bps(terms.absoluteYes), checks[2]],
  ];
}
</script>

<template>
  <div v-if="!rows.length" class="empty">该项目还没有拨款申请。</div>
  <article class="panel proposal" v-for="{ id, item, thresholds, ballot, history } in rows" :key="id">
    <header class="split">
      <div><span class="muted">申请 #{{ id + 1 }}</span><h3>{{ item.purpose }}</h3></div>
      <span class="badge" :class="'decision-' + Number(item.decision)">{{ statusText(item, now) }}</span>
    </header>
    <div class="meta"><strong>{{ eth(item.amount) }} ETH</strong><span :title="item.recipient">收款地址 {{ short(item.recipient) }}</span><span>提交于 {{ date(item.createdAt) }}</span><span>截止 {{ date(item.deadline) }}</span><span v-if="item.decision === 0n">{{ remaining(item.deadline) }}</span></div>
    <div class="track voting-track" aria-label="投票权重分布">
      <span :style="{ width: percent(item.yesWeight, project.total) }"></span>
      <span :style="{ width: percent(item.noWeight, project.total) }"></span>
    </div>
    <div class="meta vote-label"><span>赞成票权重 {{ percent(item.yesWeight, project.total) }}</span><span>反对票权重 {{ percent(item.noWeight, project.total) }}</span><span>未投票权重 {{ percent(project.total - item.yesWeight - item.noWeight, project.total) }}</span></div>
    <div class="fields three thresholds">
      <div v-for="[label, actual, rule, met] in requirements(item, thresholds)" :key="label">
        <small>{{ label }}</small><strong>{{ actual }}</strong><span :class="met ? 'pass' : 'muted'">{{ rule }} · {{ met ? "已满足" : "未满足" }}</span>
      </div>
    </div>
    <p v-if="item.decision === 2n" class="error">未通过原因：{{ requirements(item, thresholds).filter(row => !row[3]).map(row => row[0]).join("、") }}未达到要求。</p>
    <p v-else-if="item.decision === 0n" class="muted">{{ thresholds.every(Boolean) ? "当前满足全部门槛，结果待到期后结算。" : "当前尚未满足全部通过条件。" }}</p>
    <details v-if="history?.length">
      <summary>相关交易哈希</summary>
      <div v-for="entry in history" :key="entry.hash" class="event"><span>{{ entry.name }}</span><code class="hash">{{ entry.hash }}</code></div>
    </details>
    <div class="split proposal-actions">
      <small>{{ !account ? "连接钱包查看投票资格" : ballot ? (ballot === 1n ? "你已投赞成" : "你已投反对") : project.original > 0n ? "你拥有投票资格，权重来自原始出资额" : "当前账户无投票资格" }}</small>
      <div class="actions">
        <template v-if="item.decision === 0n && now < item.deadline">
          <template v-if="project.original > 0n && ballot === 0n">
            <button class="primary" :disabled="disabled" @click="emit('action', 'vote', [id, true])">赞成</button>
            <button :disabled="disabled" @click="emit('action', 'vote', [id, false])">反对</button>
          </template>
          <button v-if="same(project.creator, account)" :disabled="disabled" @click="emit('action', 'cancelProposal', [id])">撤销申请</button>
        </template>
        <button v-if="item.decision === 0n && now >= item.deadline" class="primary" :disabled="disabled" @click="emit('action', 'settleProposal', [id])">结算申请</button>
        <button v-if="item.decision === 1n && !item.paid && same(item.recipient, account)" class="primary" :disabled="disabled" @click="emit('action', 'claimPayment', [id])">领取拨款</button>
      </div>
    </div>
  </article>
</template>
