# Docker 实际验收

验收日期为 2026 年 12 月 2 日，Docker Engine 29.7.2，Compose v5.5.1。执行目录为项目根目录。验收项目 `crowdfunding-v3-check-20261202145835` 使用本机独立端口 15173、18545，保留其它 Compose 项目。

```powershell
pwsh -File scripts/accept-docker.ps1 -FreshBuild -KeepRunning
```

| 步骤 | 实际验证结果 |
|---|---|
| 无层缓存构建 | 首次 `npm ci` 遇到 ECONNRESET。保留失败证据，加入 BuildKit npm 缓存和有界重试。再次无层缓存构建时安装 265 个依赖，编译 8 个 Solidity 文件、构建 169 个前端模块。 |
| 一键启动与健康 | `docker compose up --build -d --wait` 成功。链和构建版前端均为 healthy，浏览器首页显示五个链上项目。 |
| 部署与代码 | RPC 链 ID 为 31337，构建版页面 HTTP 成功。链自动部署；工厂及五个演示地址有字节码，前端使用的 ABI、版本及部署区块哈希匹配。 |
| 交易全流程 | 通过前端代理与 EIP-1193 适配器创建项目、筹满 1 ETH、预留 0.4 ETH、投票、到期结算、发起并通过集体终止、清算、领取拨款 0.4 ETH、领取退款 0.6 ETH。11 笔交易均有成功回执。 |
| 重复部署 | 在同一运行链执行 `npm run deploy` 与 `npm run demo`。工厂和五个项目及整个清单保持一致。 |
| 停止后启动 | 实际 `docker compose stop` 后 `up -d --wait`。两服务健康，清单对应新部署区块，种子项目重新生成。 |
| 完整销毁与重建 | 实际 `docker compose down` 后 `up -d --wait`。容器和网络重新创建，部署区块再次更新，完整 11 笔流程再次通过。 |
| 浏览器与 README | 从 Compose 实际发布端口进入项目大厅。研究页两图正常加载，切换至较弱辨别场景后显示额外筛除 143 笔合理、54 笔不合理。创建表单在 Q/S/A 为 50/50/25 时显示冗余提示，连接按钮在扩展缺失时给出提示。研究页截图见本次浏览器验收记录。 |

各轮部署区块哈希如下。工厂地址相同来自相同开发账户与部署顺序，哈希变化核实是不同链启动。

| 轮次 | 部署区块哈希 |
|---|---|
| 首次 | `0xa4381f21e68a028eda3b49dce82c58e5b269e47c0bb352ef0fc64d2aeda1ef99` |
| stop / up | `0x3fa191a336884dddfc3a093aa8e8e226bbb964da6d7edf0ede4ef1958fb79553` |
| down / up | `0xdd6569fcbdec651206f6b6b85b872047c5655e117d06a1545cfc7d3977f68673` |

最后一轮项目地址为 `0x86337dDaF2661A069D0DcB5D160585acC2d15E9a`。创建交易为 `0xed85392c3f7f50fe8fc67c836481cdf78da823fb552109b35892275bdec4be50`，集体终止结算为 `0xe7de136dc980bc1ac425d30a9f6d446b19b7199ad41c0add142766a69854eb74`，退款领取为 `0x4712c28f3f04042fa4e2b9626b227c5e547d30b86174fa9c1820d201eac0186b`。交易哈希在回滚测试快照前读取并记录，之后保留五个原演示项目。

原始构建日志保留在验收主机。复验脚本会重新生成运行日志。

[部署说明](DOCKER_DEPLOYMENT.md) · [真实 MetaMask 手测清单](V3_TEST_REPORT.md)
