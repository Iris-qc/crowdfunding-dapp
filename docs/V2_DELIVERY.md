# V2 交付验收

## 功能与接口

- 创建表单支持默认或自定义 Q/S/A，并显示低阈值风险。工厂仍调用 createProject，项目通过 projectInfo 返回冻结参数。
- Crowdfunding 新增 createTermination、voteTermination、settleTermination，读取接口为 termination、terminationCount、activeTermination、nextTerminationAt、terminationBallot。终止独立于预算，预约和已经批准的拨款均按原规则处理。
- 项目大厅支持搜索；详情提供账目余额核对、预算变动、交易哈希、投票及集体终止；研究页展示生成数据。教学模式的角色切换和时间推进只面向本地测试链。
- V0.1 代码基线和实验产物保留。版本校验会为 V2 重新部署工厂。本地旧项目的 ABI 和治理参数保持原样。

## 运行与验证

- 23 项基线、30 项 V2 合约测试通过。V2 前端构建、五种演示状态、EIP-1193 适配器联调和浏览器可见页面均检查通过。
- 执行 npm run experiment:v2 可生成 54,000 个模拟样本、90 组阈值结果和四个预算原型场景的真实回执 Gas。绝对多数、双门槛、三门槛通过率为 28.19%、32.54%、31.73%。C 相较 B 同时减少合理和不合理申请的通过，结果依赖模拟行为。
- 运行和展示见 DEMO_GUIDE，代码建议顺序为 CrowdfundingFactory.sol、Crowdfunding.sol、治理测试、frontend/src/chain.mjs，再读 ALGORITHM_GUIDE 和 EXPERIMENTS。

## 未验收与研究局限

- 真实 MetaMask 扩展签名仍需人工核验。Docker 配置解析通过，命名管道不可用导致容器未实际启动。没有使用真实资产。
- 项目与事件的同块查询仍依赖完整相关日志，提案分批读取；未配置面向海量数据的索引。恶意拒收地址自身款项可能长期留存，独立支付结构允许其他参与者继续清算。余额尾差留在合约。
- 行为标签是合成假设，权重按地址计算。预算 Gas 来自小型对照合约，不能用作实际网络成本预测。尚未做第三方安全审计。
