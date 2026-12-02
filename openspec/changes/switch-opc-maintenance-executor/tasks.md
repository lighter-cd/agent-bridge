# 实施清单：switch-opc-maintenance-executor

## 1. 配置与入口

- [x] 1.1 配置新增 `maintainer_dir` / `pack_dir`，保留 `package_dir`
- [x] 1.2 配置读写与示例更新
- [x] 1.3 启动时优先选择维护工具，缺失时回退旧入口
- [x] 1.4 入口缺失只警告，不阻塞 bridge 启动

## 2. 适配器

- [x] 2.1 五个方法映射到 `opc-maintain`
- [x] 2.2 `install` / `rollback` 继续解析 `OPC_DEPLOY`
- [x] 2.3 `status` / `scan` / `forget` 解包 JSON 信封
- [x] 2.4 `forget apply` 传递 `OPC_ALLOW_APPLY_FORGET`
- [x] 2.5 保留 legacy `package_dir` 模式
- [x] 2.6 错误码透传与未知方法拒绝
- [x] 2.7 启动运行 `--version --json`，校验 contract v1 / pack v2

## 3. 测试与文档

- [x] 3.1 适配器测试覆盖新入口、apply 开关、legacy 回退、入口缺失
- [x] 3.2 配置测试覆盖新字段与序列化
- [x] 3.3 README / README.zh-CN / 规则更新
- [x] 3.4 `openspec/specs/opc-maintenance/spec.md` 更新
- [x] 3.5 `npm run gate` 通过

## 4. 归档

- [ ] 4.1 评审通过后归档到 `openspec/changes/archive/YYYY-MM-DD-switch-opc-maintenance-executor/`
