## MODIFIED Requirements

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
