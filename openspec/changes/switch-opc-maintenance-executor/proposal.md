# 提案：切换 OPC 维护执行器到 opc-maintenance

## Why

设备维护能力已经拆分：

- `opc-capabilities` 退化为只读能力包；
- `opc-maintenance` 负责安装、状态、回滚、卸载和项目记录删除。

`agent-bridge` 的 `opc-maintenance` 适配器仍调用旧的
`package_dir/dist/cli/opc-cap.js`、`project-scan.js`、`project-forget.js`，
需要切换到维护工具，同时保留过渡期回退，避免已有设备一次性失效。

## What Changes

- `[maintenance.opc]` 新增：
  - `maintainer_dir`：`dist/cli/opc-maintain.js` 所在目录；
  - `pack_dir`：能力包目录，透传为 `--pack`；
- 保留 `package_dir` 作为过渡期回退，仅在 `maintainer_dir` 缺失或入口不完整时使用；
- 适配器方法映射改为 `opc-maintain status/install/rollback/scan/forget`；
- `forget` 继续由 bridge 做本地 `allow_apply_forget` 检查，并通过
  `OPC_ALLOW_APPLY_FORGET=1` 传给维护工具；
- 维护工具 JSON 信封解包为 `extension_result`；
- 更新配置序列化、README、规格和测试。

## Impact

- `src/adapters/opc-maintenance.ts`：入口解析、参数映射、结果解析；
- `src/infra/config.ts`：新增 `maintainer_dir` / `pack_dir`，保留 `package_dir`；
- `src/app/bootstrap.ts`：按新配置创建执行器；
- README / README.zh-CN / `openspec/specs/opc-maintenance/spec.md`；
- 协议信封不变，`hello.extensions` 与五个方法不变；
- 旧配置仍可启动，但新安装应使用 `maintainer_dir`。
