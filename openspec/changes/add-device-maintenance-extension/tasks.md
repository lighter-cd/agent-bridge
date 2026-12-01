# 实施清单：add-device-maintenance-extension

> 前置：提案评审通过后再改 `src/protocol.ts` / AsyncAPI / README。

## 1. 协议类型与校验

- [ ] 1.1 `src/protocol.ts`：`PROTOCOL_CAPABILITIES` 增加 `device-maintenance`
- [ ] 1.2 `src/protocol.ts`：`hello.extensions` 类型与 `assertServerMessage` 兼容
- [ ] 1.3 `src/protocol.ts`：增加 `extension` / `extension_result` 可选消息类型
- [ ] 1.4 `src/protocol.ts`：校验必填字段、大小限制、未知字段忽略
- [ ] 1.5 单元测试：合法/非法扩展、未知方法、缺失 requestId、超限 params

## 2. 分发与降级

- [ ] 2.1 `src/app/session.ts`：收到 `extension` 时调用扩展分发器
- [ ] 2.2 未声明/未启用扩展返回 `extension_not_supported`
- [ ] 2.3 未声明方法返回 `method_not_supported`
- [ ] 2.4 扩展异常不断开主连接，返回 `internal`
- [ ] 2.5 测试：扩展关闭、旧平台、未知扩展、重复 requestId

## 3. 契约与文档

- [ ] 3.1 `contracts/asyncapi-3.0.yaml` 增加 `extension` / `extension_result` 与 `hello.extensions`
- [ ] 3.2 `README.md` / `README.zh-CN.md` 协议表与能力协商表更新
- [ ] 3.3 `.harness/rules/protocol-contract-rules.md` 补充扩展演进规则
- [ ] 3.4 `npm run contracts:check`
- [ ] 3.5 `npm run doc:check`

## 4. 验收

- [ ] 4.1 `npm run typecheck`
- [ ] 4.2 `npm run test`
- [ ] 4.3 `npm run build`
- [ ] 4.4 `npm run gate`
- [ ] 4.5 旧平台/旧 bridge 降级测试与记录

## 5. 归档

- [ ] 5.1 规格合并到 `openspec/specs/device-maintenance/spec.md`
- [ ] 5.2 提案移入 `openspec/changes/archive/YYYY-MM-DD-add-device-maintenance-extension/`
