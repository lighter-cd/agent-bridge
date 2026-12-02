# 设计：切换 OPC 维护执行器

## 1. 模式选择

```text
maintainer_dir 存在且 dist/cli/opc-maintain.js 存在
  → maintainer 模式
否则 package_dir 下旧三个入口都存在
  → legacy 模式
否则
  → 不声明扩展
```

不允许同时执行新旧两套。

## 2. 参数映射

| 方法 | maintainer 模式 |
| --- | --- |
| `capabilities.status` | `status --json --scope <scope> [--project <dir>]` |
| `capabilities.install` | `install [--pack <dir>] --ref <ref> --commit <sha> --scope <scope> --targets <t> --jsonl` |
| `capabilities.rollback` | `rollback [--to <release>] --scope <scope> --jsonl` |
| `projects.scan` | `scan [--pack <dir>] --json ...` |
| `projects.forget` | `forget --path ... --source ... [--apply] --json` |

`forget` 的本地开关通过环境变量传递：

```text
OPC_ALLOW_APPLY_FORGET=1
```

bridge 仍先做一次 `allow_apply_forget` 检查，维护工具再做一次。

## 3. 结果解析

- `install` / `rollback`：继续解析 `OPC_DEPLOY` JSONL，`phase=done, ok=true` 才成功；
- `status` / `scan` / `forget`：解析维护工具 JSON 信封：

```json
{ "ok": true, "command": "scan", "result": {}, "warnings": [] }
```

失败时透传稳定错误码：

```json
{ "ok": false, "error": { "code": "permission_denied", "message": "...", "retryable": false } }
```

## 4. 版本握手

启动时执行：

```text
opc-maintain --version --json
```

要求 `contractVersions` 包含 `1`，`packSchemaVersions` 包含 `2`；否则不声明扩展。
legacy `package_dir` 模式不做握手。

## 5. 兼容

- 旧 `package_dir` 配置继续可用；
- 新配置优先；
- 入口缺失只记录警告，bridge 正常启动；
- 协议版本、扩展版本、方法列表不变。
