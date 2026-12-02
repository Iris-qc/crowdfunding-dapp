<script setup>
import { computed, reactive, ref } from "vue";
import { parseEther } from "ethers";
import { date } from "../chain.mjs";
const props = defineProps({ now: BigInt, busy: Boolean, ready: Boolean });
const emit = defineEmits(["create"]);
const form = reactive({ name:"", description:"", target:"", fundraising:"", usage:"", custom:false,
  participation:"50", majority:"50", absoluteYes:"40", sampleYes:40, sampleNo:10 });
const step = ref(0), feedback = ref("");
const steps = ["项目信息","金额与期限","治理参数","确认"];
function basis(value) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) throw Error("门槛须为最多两位小数的百分数。");
  const [whole,fraction=""] = value.split(".");
  return Number(whole)*100 + Number(fraction.padEnd(2,"0"));
}
const terms = computed(()=>{
  if (!form.custom) return { participation:5000, majority:5000, absoluteYes:4000 };
  try {
    const p=basis(form.participation), s=basis(form.majority), a=basis(form.absoluteYes);
    if (p<1 || p>10000 || s<1 || s>=10000 || a<1 || a>10000) return null;
    return {participation:p,majority:s,absoluteYes:a};
  } catch { return null; }
});
const preview = computed(()=>{
  const t=terms.value, y=Number(form.sampleYes), n=Number(form.sampleNo);
  if (!t || !Number.isInteger(y) || !Number.isInteger(n) || y<0 || n<0 || y+n>100) return "请输入有效权重，合计不得超过 100。";
  return (y+n)*10000>=100*t.participation && y*10000>(y+n)*t.majority && y*10000>=100*t.absoluteYes
    ? "按当前参数将通过" : "按当前参数将未通过";
});
function validate(stepNumber) {
  if (stepNumber===0) {
    if (!form.name.trim() || !form.description.trim()) throw Error("请输入名称及筹资用途。");
  } else if (stepNumber===1) {
    const target=parseEther(form.target), fundingDeadline=Math.floor(new Date(form.fundraising).getTime()/1000),
      usageDeadline=Math.floor(new Date(form.usage).getTime()/1000);
    if (target<=0n || target>=(1n<<128n)) throw Error("请输入有效的正数 ETH 金额。");
    if (!fundingDeadline || !usageDeadline || BigInt(fundingDeadline)<=props.now || usageDeadline<=fundingDeadline)
      throw Error("筹资截止须晚于链上时间，使用截止须晚于筹资截止。");
    return {target,fundingDeadline,usageDeadline};
  } else if (!terms.value) throw Error("参与率及绝对赞成率为 0.01%–100%，参与者赞成率为 0.01%–99.99%。");
}
function submit() {
  feedback.value="";
  try {
    validate(step.value);
    if (step.value<3) step.value++;
    else {
      validate(0); validate(2);
      emit("create",{name:form.name.trim(),description:form.description.trim(), ...validate(1), terms:terms.value});
    }
  } catch(error) { feedback.value=error.message; }
}
</script>

<template>
  <section class="pagehead"><div><h1>创建众筹项目</h1><p>设置筹资目标、资金使用期限及治理规则。</p></div></section>
  <form class="panel form" @submit.prevent="submit">
    <ol class="wizard"><li v-for="(label,i) in steps" :key="label" :aria-current="step===i ? 'step' : undefined">{{ label }}</li></ol>
    <template v-if="step===0">
      <label>项目名称<input v-model="form.name" required maxlength="80"></label>
      <label>项目描述与筹资用途<textarea v-model="form.description" required maxlength="1500" rows="4"></textarea></label>
    </template>
    <template v-if="step===1">
      <label>目标筹资金额（ETH）<input v-model="form.target" required inputmode="decimal"></label>
      <div class="fields">
        <label>筹资截止时间<input v-model="form.fundraising" required type="datetime-local"></label>
        <label>资金使用截止时间<input v-model="form.usage" required type="datetime-local"></label>
      </div>
      <small>使用浏览器时区输入。当前链上时间 {{ date(now) }}</small>
    </template>
    <template v-if="step===2">
      <label>治理模式<select v-model="form.custom"><option :value="false">默认治理</option><option :value="true">自定义治理</option></select></label>
      <p class="hint">默认：参与率 ≥ 50%，参与者赞成率 > 50%，绝对赞成率 ≥ 40%。创建后固定。较高门槛需要更多参与或支持，也可能使申请难以通过。</p>
      <template v-if="form.custom">
        <label>最低参与率 Q（%）<input v-model="form.participation" inputmode="decimal"><small>赞成与反对的权重合计占总出资。</small></label>
        <label>参与者赞成率 S（%）<input v-model="form.majority" inputmode="decimal"><small>赞成权重占参与权重，必须严格超过该值。</small></label>
        <label>最低绝对赞成率 A（%）<input v-model="form.absoluteYes" inputmode="decimal"><small>赞成权重占总出资。</small></label>
      </template>
      <p v-if="terms && terms.absoluteYes * 10000 <= terms.participation * terms.majority" class="hint" role="status">
        当前 A ≤ Q × S。满足前两道门槛时已达到绝对赞成要求。
      </p>
      <p v-if="terms && terms.absoluteYes >= terms.participation" class="hint">
        当前 A ≥ Q。绝对赞成权重达到 A 时，参与权重也达到 Q。
      </p>
      <p v-if="terms && (terms.absoluteYes<4000 || terms.majority<5000 || terms.participation<5000)" class="hint" role="status">低于默认治理门槛，少量出资权重可能授权拨款。建议结合实际出资结构核查。</p>
      <fieldset><legend>参数演示 · 总权重 100 · 仅本地计算</legend>
        <div class="fields"><label>赞成<input v-model="form.sampleYes" type="number" min="0" max="100"></label>
        <label>反对<input v-model="form.sampleNo" type="number" min="0" max="100"></label></div>
        <output>{{preview}}</output>
      </fieldset>
    </template>
    <template v-if="step===3">
      <h2>{{form.name}}</h2><p>{{form.description}}</p>
      <dl><dt>筹资金额</dt><dd>{{form.target}} ETH</dd><dt>筹资截止</dt><dd>{{form.fundraising}}</dd>
      <dt>资金使用截止</dt><dd>{{form.usage}}</dd><dt>治理参数 Q / S / A</dt><dd>{{terms.participation/100}}% / {{terms.majority/100}}% / {{terms.absoluteYes/100}}%</dd></dl>
    </template>
    <p v-if="feedback" class="error" role="alert">{{ feedback }}</p>
    <div class="actions">
      <button v-if="step>0" type="button" @click="step--; feedback=''">上一步</button>
      <button class="primary" :disabled="busy || (step===3 && !ready)">{{step<3?'下一步':'提交创建交易'}}</button>
    </div>
  </form>
</template>

