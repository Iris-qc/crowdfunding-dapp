# 众筹资金治理 DApp

《基于以太坊智能合约的众筹资金治理机制研究与实现》课程项目。独立项目合约托管测试 ETH，使用封顶筹资、提交时预留、出资额加权表决、独立领取、集体终止和清算退款。

## 项目结构

| 路径 | 内容 |
| --- | --- |
| `contracts/` | 众筹工厂、资金治理合约及测试夹具 |
| `frontend/` | Vue 页面、Ethers 链上交互和实验展示 |
| `scripts/` | 部署、演示数据、健康检查及联调脚本 |
| `test/` | 合约、封顶筹资交互与研究计算测试 |
| `experiments/` | 实验脚本、合成样本、结果汇总和图表 |
| `docs/` | 治理与参数说明、部署验收和实验报告 |

## 课程材料

- [课程论文（PDF）](course-materials/互联网金融课程论文.pdf)
- [课程报告汇报（PPTX）](course-materials/课程报告汇报.pptx)

## Docker 启动

开启 Docker Desktop 或 Docker Engine，在项目根目录执行：

```sh
docker compose up --build -d
docker compose ps
```

打开 [本地 DApp](http://127.0.0.1:5173)。Compose 启动链、部署工厂、生成五类演示项目，再启动已经构建的 Vue 前端。只读浏览无需连接钱包。MetaMask 本地链配置使用 RPC `http://127.0.0.1:8545`、链 ID `31337`、符号 `ETH`。仅使用 Hardhat 公开的开发账户和测试 ETH。

链在容器停止或重建后从空状态启动，自动重新部署并生成演示数据。共享卷保存部署清单。项目数据和测试交易随链重启重置。端口冲突、可选教学模式、停止与验收命令见 [Docker 部署](docs/DOCKER_DEPLOYMENT.md)。

## 本机开发与测试

使用 Node.js 24 与 npm。依赖由锁文件固定。合约采用 Solidity 0.8.28、Hardhat 2.28.6、OpenZeppelin 5.2.0。前端采用 Vue 3.5.22、Vite 6.4.1 和 Ethers 6.15.0。

```sh
npm ci
npm run compile
npm test
npm run build
npm run experiment:study
```

在三个终端分别运行 `npm run chain -- --hostname 127.0.0.1`、`npm run demo`、`npm run dev -- --host 127.0.0.1 --strictPort`。可用 `npm run build` 后执行 `npm run preview -- --host 127.0.0.1 --port 5173 --strictPort` 查看构建产物。预览模式在构建前先部署清单。

- 用 #0 新建项目和拨款申请。用 #1、#2、#3 出资、投票并领取相应退款。到期后可由 #4 结算。
- “校园纪念册众筹”有两笔并行申请，预算为可用 3 ETH、预留 7 ETH。运行 `npm run demo:close` 可完成预设场景。Docker 中执行 `docker compose exec chain npm run demo:close`。合约会实付 4 ETH 并冻结 6 ETH 退款池。
- “研究实验”页直接读取 `npm run experiment:study` 生成的前端汇总与图表。基线原始数据保存在 `experiments/baseline-results/`。复跑历史生成器 `npm run experiment:baseline` 会重新生成历史文件，核对时建议在副本执行。
- `npm run smoke` 仅对专用本地链执行。测试使用 EIP-1193 适配器和真实链上调用，结束时回滚快照。真实 MetaMask 扩展按[手测清单](docs/SYSTEM_TEST_REPORT.md)验证。

## 已知局限

- 当前共有 35 条自动化测试通过。Docker 启动、重建和本地端到端交易已验收。真实 MetaMask 扩展的连接、切换账户与签名弹窗仍待手测。
- Hardhat 默认账户和私钥公开，仅供本地测试。请勿向其发送真实资产，也不要使用主网钱包参与演示。
- 实验包含固定种子的合成样本。结果受模拟假设与权重结构影响，无法直接推断现实众筹的损失或最优参数。

## 项目文档

- [基线审查](docs/BASELINE_REVIEW.md) · [研究设计](docs/RESEARCH_DESIGN.md) · [算法推导](docs/GOVERNANCE_ALGORITHMS.md)
- [实验报告](docs/EXPERIMENT_REPORT.md) · [参数指南](docs/PARAMETER_GUIDE.md) · [数据字典](experiments/study-results/DATA_DICTIONARY.md)
- [测试报告](docs/SYSTEM_TEST_REPORT.md) · [Docker 部署](docs/DOCKER_DEPLOYMENT.md) · [Docker 验收](docs/DOCKER_ACCEPTANCE.md) · [交付说明](docs/PROJECT_DELIVERY.md)
