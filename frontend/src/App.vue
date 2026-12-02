<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { Contract } from "ethers";
import CreateProject from "./components/CreateProject.vue";

import ProjectDetail from "./components/ProjectDetail.vue";
import { fundingLimitMessage, fundingRaceMessage, readFundingSnapshot } from "./funding.mjs";
import { connectWallet, demoAccounts, demoAllowed, date, eth, errorText, percent, readDeployment, readProject, rpc, same, short, signer, states, statusText, switchNetwork } from "./chain.mjs";

const Research = defineAsyncComponent(() => import("./components/Research.vue"));
const route = ref(location.hash.slice(1) || "projects");
const account = ref("");
const chain = ref("");
const filter = ref("");
const query = ref("");
const demo = ref(false);
const demoList = ref([]);
const config = shallowRef(null);
const projects = shallowRef([]);
const now = ref(0n);
const balance = ref(0n);
const loading = ref(true);
const busy = ref(false);
const notice = ref("");
const problem = ref("");
const dataProblem = ref("");
const ready = computed(() => Boolean(account.value && Number(chain.value) === 31337 && config.value && !dataProblem.value));
const selected = computed(() => projects.value.find(project => same(project.address, route.value)));
const visible = computed(() => projects.value.filter(project => (filter.value === "" || project.state === Number(filter.value)) &&
  [project.info.name,project.info.description,project.address,project.creator].some(text=>text.toLowerCase().includes(query.value.trim().toLowerCase()))));
const personal = computed(() => projects.value.filter(project => project.original || project.payment || same(project.creator, account.value)));
let version = 0;
let timer;
let refreshing = false;

function navigate(target) {
  if (route.value !== target) location.hash = target;
}
function onRoute() {
  route.value = location.hash.slice(1) || "projects";
  refresh();
}

async function refresh() {
  const request = ++version;
  const user = account.value;
  const currentRoute = route.value;
  refreshing = true;
  try {
    const deployment = await readDeployment();
    const block = await rpc.getBlock("latest");
    const factory = new Contract(deployment.factory, deployment.factoryAbi, rpc);
    const at = { blockTag: block.number };
    const count = Number(await factory.projectCount(at));
    const next = [];
    for (let start = count - 1; start >= 0; start -= 12) {
      const indices = Array.from({ length: Math.min(12, start + 1) }, (_, offset) => start - offset);
      next.push(...await Promise.all(indices.map(async index => {
        const address = await factory.projects(index, at);
        return readProject(address, deployment, user, block, same(address, currentRoute), currentRoute === "personal");
      })));
    }
    const userBalance = user ? await rpc.getBalance(user, block.number) : 0n;
    if (request !== version) return;
    config.value = deployment;
    projects.value = next;
    now.value = BigInt(block.timestamp);
    balance.value = userBalance;
    dataProblem.value = "";
  } catch (error) {
    if (request === version) dataProblem.value = errorText(error);
  } finally {
    if (request === version) {
      refreshing = false;
      loading.value = false;
    }
  }
}

async function wallet(prompt = false) {
  if (demo.value) return refresh();
  try {
    const current = await connectWallet(prompt);
    if (!same(account.value, current.account)) {
      projects.value = [];
      balance.value = 0n;
    }
    account.value = current.account;
    chain.value = current.chain;
  } catch (error) { problem.value = errorText(error); }
  await refresh();
}
const walletChanged = () => wallet();
async function useDemo() {
  problem.value="";
  try {
    if (demo.value) {demo.value=false; await wallet(); return;}
    demoList.value=(await demoAccounts()).slice(0,6);
    if (!demoList.value.length) throw Error("本地节点未提供测试账户。");
    demo.value=true;
    account.value=demoList.value[0];
    chain.value="0x7a69";
    await refresh();
  } catch(error) { problem.value=errorText(error); }
}
async function advanceDemo() {
  busy.value=true;
  try {
    await demoAccounts();
    await rpc.send("evm_increaseTime",[86400]);
    await rpc.send("evm_mine",[]);
    await refresh();
  } catch(error) { problem.value=errorText(error); }
  finally {busy.value=false;}
}
async function unlock() {
  busy.value = true;
  problem.value = "";
  try {
    if (account.value && Number(chain.value) !== 31337) await switchNetwork();
    else if (account.value) await window.ethereum.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    await wallet(!account.value);
  } catch (error) { problem.value = errorText(error); }
  finally { busy.value = false; }
}

async function transact(method, args, project) {
  if (!ready.value || busy.value) return;
  const deployment = config.value;
  const address = project?.address || deployment.factory;
  const abi = project ? deployment.projectAbi : deployment.factoryAbi;
  busy.value = true;
  problem.value = "";
  notice.value = "请在钱包确认交易…";
  let contract;
  let fundingBeforeSend;
  try {
    const connectedSigner = await signer(demo.value ? account.value : "");
    if (!same(await connectedSigner.getAddress(), account.value)) throw Error("钱包账户已切换，请刷新后重试。");
    const block = await connectedSigner.provider.getBlock(deployment.block);
    if (block?.hash !== deployment.blockHash) throw Error("钱包连接的本地链与页面不同，请检查钱包 RPC。");
    contract = new Contract(address, abi, connectedSigner);
    if (method === "contribute") {
      const current = await readFundingSnapshot(contract, rpc);
      const message = fundingLimitMessage(current, args[0].value, current.remaining < project.info.target - project.total);
      if (message) throw Error(message);
      fundingBeforeSend = current;
    }
    const tx = await contract[method](...args);
    notice.value = "等待区块确认 " + short(tx.hash);
    const receipt = await tx.wait();
    notice.value = "交易已确认 " + short(receipt.hash);
    if (method === "createProject") {
      const created = receipt.logs.find(log => log.eventName === "ProjectCreated");
      if (created) navigate(created.args.project);
    }
    await refresh();
  } catch (error) {
    notice.value = "";
    problem.value = errorText(error, contract?.interface);
    if (fundingBeforeSend && error?.code !== "ACTION_REJECTED" && error?.code !== 4001 &&
        error?.info?.error?.code !== 4001 && error?.code !== "TRANSACTION_REPLACED") {
      try {
        const current = await readFundingSnapshot(contract, rpc);
        const message = fundingRaceMessage(fundingBeforeSend, current, args[0].value);
        if (message) problem.value = message;
      } catch {
        // 保留原交易错误，下面仍会刷新页面。
      }
    }
    await refresh();
  } finally { busy.value = false; }
}

onMounted(async () => {
  globalThis.addEventListener("hashchange", onRoute);
  window.ethereum?.on?.("accountsChanged", walletChanged);
  window.ethereum?.on?.("chainChanged", walletChanged);
  timer = setInterval(() => { if (!loading.value && !busy.value && !refreshing) refresh(); }, 6000);
  await wallet();
});
onUnmounted(() => {
  clearInterval(timer);
  globalThis.removeEventListener("hashchange", onRoute);
  window.ethereum?.removeListener?.("accountsChanged", walletChanged);
  window.ethereum?.removeListener?.("chainChanged", walletChanged);
});
</script>

<template>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="#projects"><span class="brand-mark" aria-hidden="true">◇</span><span>众筹治理台</span></a>
      <nav aria-label="主导航">
        <a href="#projects" :aria-current="route === 'projects' || selected ? 'page' : undefined">项目大厅</a>
        <a href="#research" :aria-current="route === 'research' ? 'page' : undefined">研究实验</a>
        <a href="#personal" :aria-current="route === 'personal' ? 'page' : undefined">个人中心</a>
      </nav>
      <div class="wallet">
        <span class="network" v-if="account"><i></i>{{ Number(chain) === 31337 ? "本地链 · " + eth(balance) + " ETH" : "网络不匹配" }}</span>
        <button v-if="!demo && (!account || Number(chain) !== 31337)" :disabled="busy" @click="unlock">{{ account ? "切换本地网络" : "连接钱包" }}</button>
        <button v-else-if="!demo" class="account" :title="account + ' · 切换钱包账户'" :aria-label="'切换钱包账户 ' + short(account)" :disabled="busy" @click="unlock">{{ short(account) }}</button>
      </div>
    </div>
  </header>
  <main>
    <div v-if="demoAllowed()" class="banner actions">
      <button :disabled="busy" @click="useDemo">{{demo?'退出教学模式':'启用本地教学模式'}}</button>
      <template v-if="demo">
        <label>测试账户 <select v-model="account" :disabled="busy" @change="refresh"><option v-for="(a,i) in demoList" :key="a" :value="a">{{['发起人','出资人 A','出资人 B','出资人 C','访客','测试账户'][i]}} · {{short(a)}}</option></select></label>
        <button :disabled="busy" @click="advanceDemo">本地推进一天</button>
      </template>
    </div>
    <div v-if="problem || dataProblem" class="banner error" role="alert">{{ problem || dataProblem }} <button v-if="dataProblem" @click="refresh">重试</button></div>
    <div v-if="notice" class="banner" role="status">{{ notice }}</div>
    <div v-if="loading" class="empty" role="status">正在读取本地链…</div>
    <Research v-else-if="route === 'research'" />
    <template v-else>
      <template v-if="route === 'projects'">
        <section class="pagehead">
          <div><h1>众筹项目</h1><p>查看链上筹资进度、拨款表决和资金去向。</p></div>
          <a href="#create" class="button primary">＋ 创建项目</a>
        </section>
        <div class="filters" aria-label="项目状态">
          <input v-model="query" type="search" aria-label="搜索项目" placeholder="名称、描述或地址">
          <button :class="{ chosen: filter === '' }" @click="filter = ''">全部项目</button>
          <button v-for="(label, index) in states" :key="label" :class="{ chosen: filter === index }" @click="filter = index">{{ label }}</button>
          <span>{{ visible.length }} 个项目</span>
        </div>
        <div v-if="!visible.length && !dataProblem" class="empty">此状态下暂无项目。</div>
        <div class="project-grid">
          <article v-for="project in visible" :key="project.address" class="panel project-card">
            <header class="split"><span class="badge" :class="'state-' + project.state">{{ states[project.state] }}</span><span class="address" :title="project.address">{{ short(project.address) }}</span></header>
            <h2><a :href="'#' + project.address">{{ project.info.name }}</a></h2>
            <p>{{ project.info.description }}</p>
            <div class="muted">发起人 {{short(project.creator)}} · 筹资截止 {{date(project.info.fundingDeadline)}}</div>
            <div class="muted">治理截止 {{date(project.info.usageDeadline)}}<span v-if="project.original"> · 已出资 {{eth(project.original)}} ETH</span></div>
            <div class="split progress-label"><span>已筹资金</span><strong>{{ percent(project.total, project.info.target) }}</strong></div>
            <div class="track"><span :style="{ width: percent(project.total, project.info.target) }"></span></div>
            <div class="split card-bottom"><span><strong>{{ eth(project.total) }}</strong> / {{ eth(project.info.target) }} ETH</span><a :href="'#' + project.address">查看项目 →</a></div>
          </article>
        </div>
      </template>
      <CreateProject v-else-if="route === 'create'" :now="now" :busy="busy" :ready="ready" @create="data => transact('createProject', [data])" />
      <template v-else-if="route === 'personal'">
        <section class="pagehead"><div><h1>个人中心</h1><p>查看创建及参与的项目、投票记录和可领取资金。</p></div></section>
        <div v-if="!account" class="empty">请先连接钱包。</div>
        <div v-else-if="!personal.length" class="empty">当前账户暂无项目记录。</div>
        <article v-for="project in personal" :key="project.address" class="panel personal-card">
          <header class="split">
            <h2><a :href="'#' + project.address">{{ project.info.name }}</a></h2><span class="badge" :class="'state-' + project.state">{{ states[project.state] }}</span>
          </header>
          <div class="meta"><span v-if="same(project.creator, account)">发起人</span><span>原始出资 {{ eth(project.original) }} ETH</span><span>待领取拨款 {{ eth(project.payment) }} ETH</span><span>应得退款 {{ eth(project.refund) }} ETH</span></div>
          <div v-for="{ id, item, ballot } in project.proposals?.filter(row => row.ballot || (row.item.decision === 1n && !row.item.paid && same(row.item.recipient, account)))" :key="id" class="split event">
            <span>{{ item.purpose }} · {{ statusText(item, now) }}<template v-if="ballot"> · 已投{{ ballot === 1n ? "赞成" : "反对" }}</template></span>
            <button v-if="item.decision === 1n && !item.paid && same(item.recipient, account)" :disabled="!ready || busy" @click="transact('claimPayment', [id], project)">领取拨款</button>
          </div>
          <div class="actions">
            <button v-if="project.refund > 0n" class="primary" :disabled="!ready || busy" @click="transact('claimRefund', [], project)">领取退款</button>
            <a :href="'#' + project.address">查看治理与清算 →</a>
          </div>
        </article>
      </template>
      <ProjectDetail v-else-if="selected?.proposals" :project="selected" :account="account" :now="now" :disabled="!ready || busy" @action="(method, args) => transact(method, args, selected)" />
      <div v-else class="empty">{{ selected ? "正在读取项目详情…" : "正在查找项目，或该地址未在当前工厂注册。" }}</div>
    </template>
  </main>
  <footer>以太坊本地仿真网络 · 测试 ETH</footer>
</template>
