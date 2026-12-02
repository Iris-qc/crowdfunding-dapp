# 合约开发指南

从 `CrowdfundingFactory.sol` 的 `createProject` 开始阅读。工厂传入调用者地址作为真实发起人，记录新合约地址并发出 `ProjectCreated`。前端由 `projectCount` 和 `projects(index)` 读取目录。

## 主数据

| 数据 | 内容 |
|---|---|
| Project、Terms | 项目名、用途、金额上限、截止时间和三重门槛 |
| Proposal | 用途、收款地址、金额、期限、最终决定和领取标志 |
| contribution | 账户累计原始出资 |
| ballot | 申请编号和地址对应的投票记录。0 未投，1 赞成，2 反对 |
| claimablePayment | 指定收款地址待领总额。实际领取按申请编号执行 |
| refundPool、refunded、refundClaimed | 冻结退款总额、累计已退金额和单账户领取标志 |

## 调用顺序

1. `createProject` 后在截止前调用 `contribute`。不足额时到期可调用 `finalizeFunding` 记录失败事件，符合条件的出资人也可直接调用 `claimRefund`。
2. 筹满后发起人调用 `createProposal` 预留资金。符合资格的地址调用 `vote`。发起人可在截止前调用 `cancelProposal`。
3. 到期后任意地址调用 `settleProposal`。此步骤只改变账目。批准后由指定收款地址调用 `claimPayment`。
4. 发起人可调用 `endProject`。资金使用到期后任意地址同样可触发，也可在待处理计数为零时直接调用 `finalizeProject`。已有申请的结算不受清算启动影响。
5. `finalizeProject` 冻结退款池。出资人调用 `claimRefund`，已批准拨款也继续可领。

建议接着阅读 `state` 和 `thresholds`，再顺着 `createProposal → settleProposal → claimPayment` 查看三次账目变更，最后阅读 `finalizeProject → claimableRefund → claimRefund`。所有金额均以 Wei 记账。关键变动有具名事件和索引字段。两个领取入口共用重入锁，外部转账失败时整笔交易回滚。测试夹具和实验基准合约由各自的脚本部署，业务工厂只部署 Crowdfunding。

## V2 代码阅读顺序

先看工厂 createProject 如何用 msg.sender 初始化不可替代的 creator。跟踪 4、3、3 ETH 的三个账户，contribution 中保存累计原始权重；contribute 最后一笔达目标后才写可用预算。createProposal 将一笔授权候选金额由可用转入预留。vote 拿的是原始贡献，无需再次支付权重；settleProposal 决定预留应转入待付还是退回可用。claimPayment 只允许指定收款地址在领取时移动待付款，再发出外部调用。

接着读 createTermination、voteTermination、settleTermination。它们使用独立映射与状态；赞成达到原始总权重三分之二可触发同一个清算入口。退出状态仍允许处理旧申请。finalizeProject 在 pendingCount 为零时冻结退款；claimRefund 使用向下取整的乘除，任何领取次序产生相同个人退款额。最后从 frontend/src/chain.mjs 跟踪 ABI 快照、钱包签名与回执回读。
