# 实施清单：add-plugin-system

> 前置：提案评审通过后再改核心协议/配置。P1–P6 需要确认。

## 1. 核心插件协议

- [ ] 1.1 冻结 `extension` / `extension_result` 为插件协议 v1
- [ ] 1.2 `hello.extensions` 增加可选 `protocolVersion` / `scopes`
- [ ] 1.3 核心按 `scopes[method]` 做服务身份鉴权，移除 OPC 方法名
- [ ] 1.4 保持旧字段兼容，未知字段忽略
- [ ] 1.5 协议/规格/README 改为通用插件描述

## 2. 插件宿主

- [ ] 2.1 新增 `src/plugins/`：清单解析、包解析、配置
- [ ] 2.2 实现 stdio 子进程生命周期：init / ready / invoke / result / shutdown
- [ ] 2.3 实现超时、并发、消息大小、崩溃退避与不可用状态
- [ ] 2.4 插件未 ready 时不写入 `hello.extensions`
- [ ] 2.5 审计记录 plugin id / method / requestId / 结果码 / 耗时
- [ ] 2.6 假插件单元测试与崩溃/超时测试

## 3. 配置迁移

- [ ] 3.1 新增 `[plugins.<id>]`：enabled / package / version / protocol_version / plugin_dir / options
- [ ] 3.2 `options` 原样传给插件，核心不解释
- [ ] 3.3 `[maintenance]` 作为兼容别名，保留一个发布周期
- [ ] 3.4 包名/版本/清单 id 校验，拒绝平台传入的包名或 URL
- [ ] 3.5 配置测试与迁移测试

## 4. OPC 插件包

- [ ] 4.1 新建 `packages/agent-bridge-plugin-opc`（或独立仓库）
- [ ] 4.2 `agentBridge` 清单与 stdio 入口
- [ ] 4.3 迁移 OPC 方法、参数校验、结果解析、scope 与本地开关
- [ ] 4.4 插件调用 `opc-maintain` 固定入口，不拼 shell
- [ ] 4.5 插件自有契约、README、测试
- [ ] 4.6 插件打包为独立 npm tarball，固定版本

## 5. 切换与清理

- [ ] 5.1 插件与内置 OPC 适配器并行验证
- [ ] 5.2 默认优先 `[plugins.opc]`，旧配置自动转换
- [ ] 5.3 删除 `src/adapters/opc-maintenance.ts`
- [ ] 5.4 删除 `scopeForOpcMethod` 与 OPC 专属配置
- [ ] 5.5 删除核心 OPC 规格/文档，迁移到插件包
- [ ] 5.6 `opc_hub` 适配新描述符（如需要）
- [ ] 5.7 `npm run gate` 与插件端到端测试

## 6. 归档

- [ ] 6.1 规格合并到 `openspec/specs/plugin-system/spec.md`
- [ ] 6.2 提案移入 `openspec/changes/archive/YYYY-MM-DD-add-plugin-system/`
- [ ] 6.3 更新 `openspec/changes/README.md`
