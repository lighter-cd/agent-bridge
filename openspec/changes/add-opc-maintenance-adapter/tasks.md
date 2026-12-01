# 实施清单：add-opc-maintenance-adapter

> 前置：`add-device-maintenance-extension` 已实现；opc-capabilities 的 `opc-maintenance-v1` 契约已评审。

## 1. 配置与启动

- [ ] 1.1 新增 `[maintenance]` / `[maintenance.opc]` 配置解析
- [ ] 1.2 默认关闭；配置无效时不声明扩展并告警
- [ ] 1.3 校验 `package_dir` 下固定入口存在
- [ ] 1.4 配置测试：默认关闭、缺入口、显式启用

## 2. 执行器

- [ ] 2.1 新增 `src/adapters/opc-maintenance.ts`
- [ ] 2.2 方法白名单与参数校验，引用 opc-maintenance v1
- [ ] 2.3 `execFile` / `spawn` 参数数组，禁止 shell
- [ ] 2.4 `OPC_DEPLOY` / `OPC_PROJECT` / JSON 结果解析
- [ ] 2.5 超时、取消、并发、幂等、审计
- [ ] 2.6 失败映射到稳定错误码

## 3. 接入

- [ ] 3.1 `src/app/session.ts` 将 `opc` 扩展分发给执行器
- [ ] 3.2 扩展声明只列出实际启用方法
- [ ] 3.3 scope：`device:read` / `device:maintain`
- [ ] 3.4 `projects.forget apply` 额外检查 `allow_apply_forget`
- [ ] 3.5 旧平台/扩展关闭时不处理

## 4. 测试

- [ ] 4.1 fake Node/CLI fixture，不执行真实安装
- [ ] 4.2 参数不拼 shell、非法路径、非法 ref/commit
- [ ] 4.3 超时、取消、并发、重复 requestId
- [ ] 4.4 install 成功/失败解析、scan/forget 结果
- [ ] 4.5 权限拒绝与本地开关

## 5. 文档

- [ ] 5.1 README / README.zh-CN 配置与安全说明
- [ ] 5.2 部署文档链接 opc-capabilities maintenance contract
- [ ] 5.3 审计字段说明

## 6. 验收

- [ ] 6.1 `npm run typecheck`
- [ ] 6.2 `npm run test`
- [ ] 6.3 `npm run build`
- [ ] 6.4 `npm run contracts:check`
- [ ] 6.5 `npm run gate`

## 7. 归档

- [ ] 7.1 规格合并到 `openspec/specs/opc-maintenance/spec.md`
- [ ] 7.2 提案移入 `openspec/changes/archive/YYYY-MM-DD-add-opc-maintenance-adapter/`
