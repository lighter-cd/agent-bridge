# opc-maintenance 规格

## Purpose

定义 bridge 本地 OPC 维护执行器：默认关闭、固定方法/入口、权限与本地开关。
业务命令语义以 `opc-maintenance` 的维护契约为准；能力包由 `opc-capabilities` 提供。

## Requirements

### Requirement: OPC 维护适配器本地启用

bridge SHALL 只在本地配置显式启用且维护入口校验通过时，声明
`extensions` 中的 `opc` 方法和 `device-maintenance` 能力。
维护入口优先使用 `maintainer_dir/dist/cli/opc-maintain.js`；过渡期可使用
`package_dir` 下的旧 `opc-cap.js` / `project-scan.js` / `project-forget.js`。
未启用或配置无效时 SHALL NOT 声明，且 bridge 正常启动。

#### Scenario: 默认关闭

- **WHEN** 配置没有 `[maintenance]` 或 `enabled = false`
- **THEN** `hello` 不声明 `opc` 扩展
- **AND** 收到扩展请求时返回 `extension_not_supported`

#### Scenario: 入口缺失

- **WHEN** `enabled = true` 但 `maintainer_dir` 下缺少 `opc-maintain.js`，且 `package_dir` 也不完整
- **THEN** bridge 不声明 `opc` 扩展
- **AND** 启动日志记录明确警告

#### Scenario: 使用维护工具

- **WHEN** `maintainer_dir` 下存在 `dist/cli/opc-maintain.js`
- **THEN** bridge 使用维护工具执行五个固定方法
- **AND** 不调用旧 `opc-cap.js`

#### Scenario: 版本不兼容

- **WHEN** `opc-maintain --version --json` 不支持 contract v1 或 pack schema v2
- **THEN** bridge 不声明 `opc` 扩展
- **AND** 启动日志记录警告

### Requirement: OPC 方法白名单

bridge SHALL 只接受 `opc-maintenance-v1` 中声明的五个方法，并使用固定 Node 入口和参数数组执行；
SHALL NOT 接受任意 shell 字符串、任意可执行文件或自由 prompt。

#### Scenario: 合法安装请求

- **WHEN** 平台调用 `capabilities.install` 且参数通过校验、scope 为 `device:maintain`
- **THEN** bridge 启动固定入口，传入参数数组
- **AND** 解析 `OPC_DEPLOY` 并返回结构化结果

#### Scenario: 未声明方法

- **WHEN** 平台调用白名单外方法
- **THEN** bridge 返回 `method_not_supported`
- **AND** 不启动任何子进程

### Requirement: 维护操作权限与本地开关

bridge SHALL 同时校验平台 scope 和本地配置；`projects.forget` 的 `apply=true`
还要求本地 `allow_apply_forget = true`。

#### Scenario: 缺少写权限

- **WHEN** 平台调用 `capabilities.install` 但 scope 不是 `device:maintain`
- **THEN** bridge 返回 `unauthorized` 或 `permission_denied`
- **AND** 不执行安装

#### Scenario: Forget apply 未本地允许

- **WHEN** 平台发送 `projects.forget` 且 `apply=true`，但 `allow_apply_forget=false`
- **THEN** bridge 返回 `permission_denied`
- **AND** 不执行删除
