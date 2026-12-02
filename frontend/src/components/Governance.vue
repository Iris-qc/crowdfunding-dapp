<script setup>
import { computed, ref } from "vue";
import {date, eth, governance, percent, short} from "../chain.mjs";
const props = defineProps({project:Object, now:BigInt, disabled:Boolean});
const emit = defineEmits(["action"]);
const reason = ref("");
const risk = computed(()=>governance(props.project));
const terms = computed(() => props.project.info.terms);
const canPropose = computed(()=>props.project.state===2 && props.project.original>0n &&
  !props.project.activeTermination && props.now >= props.project.nextTerminationAt &&
  props.now+86400n <= props.project.info.usageDeadline);
const rule = value => (Number(value)/100).toString()+"%";
</script>

<template>
  <section class="panel" aria-labelledby="governance-title">
    <h2 id="governance-title">治理分析</h2>
    <dl><dt>当前门槛</dt><dd>参与 ≥ {{rule(project.info.terms.participation)}} · 参与者赞成 > {{rule(project.info.terms.majority)}} · 绝对赞成 ≥ {{rule(project.info.terms.absoluteYes)}}</dd>
      <dt>最大地址权重</dt><dd>{{eth(risk.top)}} ETH · {{percent(risk.top,project.total)}}</dd>
      <dt>出资集中度 HHI</dt><dd>{{risk.hhi.toFixed(4)}}</dd>
      <dt>最大地址单独批准拨款</dt><dd>{{risk.independent ? '可达到全部门槛' : '达不到全部门槛'}}</dd>
      <dt>最大地址阻止拨款</dt><dd>缺席 {{risk.vetoByAbstention?'可':'不可'}} · 投反对 {{risk.vetoByOpposition?'可':'不可'}}</dd>
      <dt>最大地址阻止集体终止</dt><dd>{{risk.canBlockExit?'可':'不可'}}</dd>
      <dt>链上账目</dt><dd>{{risk.book === project.total && risk.solvent ? '总额与资金义务核对通过' : '账目或余额不匹配'}} · 实际余额 {{eth(project.actualBalance)}} ETH</dd>
      <dt v-if="project.actualBalance > risk.held">账外余额</dt><dd v-if="project.actualBalance > risk.held">{{eth(project.actualBalance-risk.held)}} ETH</dd>
    </dl>
    <p v-if="terms.absoluteYes * 10000n <= terms.participation * terms.majority" class="hint">A ≤ Q × S，前两道门槛已保证绝对赞成要求。</p>
    <p v-if="terms.absoluteYes >= terms.participation" class="hint">A ≥ Q，绝对赞成权重达到 A 时已满足参与要求。</p>
    <p class="muted">按链上出资事件聚合。地址可能属于同一实际控制人。阻止能力以其余地址全部赞成为对照，集中度本身不能证明项目是否安全。</p>
    <details><summary>出资结构（{{risk.entries.length}} 个地址）</summary>
      <div v-for="entry in risk.entries.slice(0,30)" :key="entry.address" class="split event">
        <code :title="entry.address">{{short(entry.address)}}</code><span>{{eth(entry.weight)}} ETH · {{percent(entry.weight,project.total)}}</span>
      </div>
      <p v-if="risk.entries.length>30">仅展示权重最高的 30 个地址，指标使用全部地址。</p>
    </details>
  </section>
  <section v-if="project.state>=2" class="panel" aria-labelledby="exit-title">
    <h2 id="exit-title">出资人集体终止</h2>
    <p>投票期为 24 小时，赞成权重至少等于原总出资的三分之二。通过后进入清算，既有拨款申请和已批准支付保留。</p>
    <form v-if="canPropose" class="form" @submit.prevent="emit('action','createTermination',[reason.trim()]); reason=''">
      <label>终止理由<input v-model="reason" required maxlength="160"></label>
      <button class="primary" :disabled="disabled || !reason.trim()">发起终止提案</button>
    </form>
    <p v-else-if="project.state===2 && project.original>0n && !project.activeTermination" class="muted">创建受冷却期和剩余资金使用期限制；至少需要完整 24 小时投票窗口。</p>
    <article v-for="{id,item,ballot} in project.terminations" :key="id.toString()" class="event">
      <h3>#{{id+1n}} {{item.reason}}</h3>
      <p>发起人 {{short(item.proposer)}} · 创建 {{date(item.createdAt)}} · 截止 {{date(item.deadline)}}</p>
      <p>赞成 {{percent(item.yesWeight,project.total)}} · 反对 {{percent(item.noWeight,project.total)}} · 参与 {{percent(item.yesWeight+item.noWeight,project.total)}}</p>
      <p>{{[now>=item.deadline?'待结算':'表决中','通过','未通过','因项目已进入退出流程而终止'][Number(item.decision)]}}<span v-if="ballot"> · 已投{{ballot===1n?'赞成':'反对'}}</span></p>
      <div v-if="item.decision===0n" class="actions">
        <template v-if="now<item.deadline && !ballot && project.original>0n && project.state===2">
          <button :disabled="disabled" @click="emit('action','voteTermination',[id,true])">赞成终止</button>
          <button :disabled="disabled" @click="emit('action','voteTermination',[id,false])">反对终止</button>
        </template>
        <button v-if="now>=item.deadline" :disabled="disabled" @click="emit('action','settleTermination',[id])">结算终止提案</button>
      </div>
    </article>
    <p v-if="!project.terminations.length" class="muted">暂无终止提案。</p>
  </section>
</template>

