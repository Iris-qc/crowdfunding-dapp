# Docker 部署

依赖 Docker Engine 或 Docker Desktop 和 Docker Compose 插件。项目根目录执行：

```sh
docker compose up --build -d
docker compose ps
docker compose logs frontend
```

首页为 [http://127.0.0.1:5173](http://127.0.0.1:5173)，RPC 默认 `http://127.0.0.1:8545`，两者仅绑定主机回环地址。MetaMask 使用本地链 31337。其他服务若占用默认端口，在 PowerShell 设置 `$env:DAPP_PORT='15173'` 和 `$env:RPC_PORT='18545'`，再运行同一命令。实际浏览器钱包 RPC 提示随构建参数同步。教学模式可在构建前设置 `VITE_LOCAL_DEMO=1`，该模式仅使用本地 Hardhat 解锁测试账户，默认关闭。

镜像内编译合约并构建 Vue 前端。链服务启动后自动部署、填充五类场景。前端使用本地 Vite 预览服务和容器内 RPC 代理。共享部署卷由链写入，由前端只读。两个健康检查验证链 ID、部署区块、有效工厂及演示项目字节码。前端检查额外经过实际 HTTP 与 RPC 代理。启动顺序由 Compose 的 `service_healthy` 设置控制。[Docker 官方启动顺序文档](https://docs.docker.com/compose/how-tos/startup-order/)

Hardhat 为内存演示链，容器重启会重置所有链上状态。旧清单的区块哈希不匹配时会重新部署。部署地址可能因同账户和 nonce 再次相同，验收看区块哈希和链上代码。生产部署、公开 RPC 和真实资产不在本项目范围内。

```sh
docker compose stop
docker compose up -d --wait
docker compose down
```

用 PowerShell 7 执行 `pwsh -File scripts/accept-docker.ps1 -FreshBuild` 可重做隔离容器验收。验收使用独立 Compose 项目与 15173、18545 本机端口，包含实链交易、停止后启动以及 down/up。使用 `-KeepRunning` 保留最后一次演示部署。验收默认输出到 `docs/evidence/v3-docker-acceptance.log`，目录不存在时由脚本创建。默认项目与端口继续按上方 Compose 命令使用。
