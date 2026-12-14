<script setup>
import { computed, ref } from "vue";
import research from "../research-study.generated.json";
import costFigure from "../../../experiments/study-results/historical-costs.svg";
import parameterFigure from "../../../experiments/study-results/parameter-tradeoffs.svg";
const { historical, voting, budget } = research;
const scenario = ref(voting.groups[0].id);
const active = computed(() => voting.groups.find(row => row.id === scenario.value));
const budgetCase = ref(budget.examples[0].id);
const selectedBudget = computed(() => budget.examples.find(item => item.id === budgetCase.value));
const percent = value => (value * 100).toFixed(2) + "%";
const units = value => value.toLocaleString("zh-CN");
const ratio = value => Number(value.toFixed(3)).toString();
const costLabel = interval => {
  if (!interval) return "无";
  if (interval[1] === null) return "≥ " + ratio(interval[0]);
  return ratio(interval[0]) + "–" + ratio(interval[1]);
};
</script>

<template>
  <section class="pagehead"><div><h1>研究实验</h1><p>比较相同选票下的授权错误，以及预算预留对按时交付的影响。</p></div></section>
  <section class="panel">
    <h2>初始模拟样本复算</h2>
    <p>{{ units(historical.samples) }} 条历史合成样本。相对双门槛，默认三门槛少批准 {{ historical.switches.B_minus_C.bad }} 笔不合理申请，同时少批准 {{ historical.switches.B_minus_C.good }} 笔合理申请。</p>
    <p class="muted">图中 r 为错误批准的单位成本与错误拒绝的单位成本之比。历史样本的单位错误成本不代表真实收益或损失。</p>
    <img class="research-chart" :src="costFigure" alt="初始模拟样本下三种机制的单位错误成本曲线，默认三门槛没有最低成本区间">
  </section>
  <section class="panel">
    <h2>受控投票情景</h2>
    <p class="muted">每个情景使用相同的三组种子。两个合理性标签各占一半。金额只用于表示合成风险敞口。</p>
    <label>情景<select v-model="scenario"><option v-for="row in voting.groups" :key="row.id" :value="row.id">{{ row.name }}</option></select></label>
    <p>样本 {{ units(active.samples) }} · 最大地址权重 {{ percent(Math.max(...active.weights) / 10000) }} · 平均权重参与 {{ percent(active.observedTurnout) }}</p>
    <div class="table-scroll">
      <table>
        <thead><tr><th>机制</th><th>合理通过</th><th>不合理通过</th><th>错误拒绝</th><th>错误批准</th><th>模拟风险敞口</th><th>成本最低的 r 区间</th></tr></thead>
        <tbody><tr v-for="(rule, i) in active.mechanisms" :key="rule.id">
          <th scope="row">{{ rule.title }}</th><td>{{ percent(rule.reasonableApproval) }}</td><td>{{ percent(rule.unreasonableApproval) }}</td>
          <td>{{ rule.FN }}</td><td>{{ rule.FP }}</td><td>{{ units(rule.fpAmount) }}</td><td>{{ costLabel(active.costs[i].interval) }}</td>
        </tr></tbody>
      </table>
    </div>
    <p>第三道门槛额外筛除 {{ active.switches.B_minus_C.good }} 笔合理和 {{ active.switches.B_minus_C.bad }} 笔不合理申请。区间端点允许并列。</p>
  </section>
  <section class="panel">
    <h2>治理参数权衡</h2>
    <img class="research-chart" :src="parameterFigure" alt="均匀、低参与和大额地址偏向情景的参数权衡图">
    <div class="table-scroll">
      <table>
        <thead><tr><th>Q / S / A</th><th>合理通过</th><th>不合理通过</th><th>模拟风险敞口</th><th>第三门槛额外筛除</th><th>理论冗余</th></tr></thead>
        <tbody><tr v-for="rule in active.parameters" :key="rule.id">
          <th scope="row">{{ rule.Q / 100 }}% / {{ rule.S / 100 }}% / {{ rule.A / 100 }}% <span v-if="rule.id === 'default'">· 默认</span></th>
          <td>{{ percent(rule.reasonableApproval) }}</td><td>{{ percent(rule.unreasonableApproval) }}</td><td>{{ units(rule.fpAmount) }}</td>
          <td>合理 {{ rule.extraGood }} · 不合理 {{ rule.extraBad }}</td>
          <td>{{ rule.absoluteRedundant ? "绝对赞成门槛" : rule.participationRedundant ? "参与率门槛" : "—" }}</td>
        </tr></tbody>
      </table>
    </div>
  </section>
  <section class="panel">
    <h2>动态预算案例</h2>
    <p>共同初始预算 {{ budget.initialBudgetUnits }} 单位。两组共享到达日、需求金额、表决结局和项目截止。审批结束后立即尝试付款。</p>
    <label>案例<select v-model="budgetCase"><option v-for="item in budget.examples" :key="item.id" :value="item.id">{{ item.title }}</option></select></label>
    <div class="table-scroll">
      <table><thead><tr><th>机制</th><th>已付金额</th><th>获批未付</th><th>表决轮次</th><th>实际重试</th><th>预留金额 × 天</th><th>潜在通过但未完成</th></tr></thead>
      <tbody><tr v-for="row in selectedBudget.outcomes" :key="row.mode">
        <th scope="row">{{ row.mode === "reserve" ? "提交时预留" : "付款时检查" }}</th>
        <td>{{ row.paidUnits }}</td><td>{{ row.approvedUnpaid }}</td><td>{{ row.reviewRounds }}</td>
        <td>{{ row.retried }}</td><td>{{ row.reservationDays }}</td><td>{{ row.unfinishedPotentialApprovals }}</td>
      </tr></tbody></table>
    </div>
  </section>
</template>

<style scoped>
.research-chart { display: block; width: 100%; height: auto; margin: 12px auto; max-width: 1000px; }
</style>
