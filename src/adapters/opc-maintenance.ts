/**
 * OPC 维护执行器：非 LLM、固定入口、参数数组、无 shell。
 *
 * 业务契约在 opc-capabilities 的 docs/maintenance-contract.md；
 * 本文件只负责把 extension 方法映射到已安装的 opc-capabilities 包。
 */
import { execFile, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import type {
  ExtensionCommand,
  ExtensionDescriptor,
  ExtensionResultMessage,
} from '../protocol.js';

export const OPC_EXTENSION_ID = 'opc';
export const OPC_EXTENSION_VERSION = 1;

export const OPC_MAINTENANCE_METHODS = [
  'capabilities.status',
  'capabilities.install',
  'capabilities.rollback',
  'projects.scan',
  'projects.forget',
] as const;

export type OpcMaintenanceMethod = (typeof OPC_MAINTENANCE_METHODS)[number];

const METHOD_SCOPES: Record<OpcMaintenanceMethod, string> = {
  'capabilities.status': 'device:read',
  'capabilities.install': 'device:maintain',
  'capabilities.rollback': 'device:maintain',
  'projects.scan': 'device:read',
  'projects.forget': 'device:maintain',
};

export interface OpcMaintenanceOptions {
  /** 新维护执行器目录，入口 dist/cli/opc-maintain.js。 */
  maintainerDir?: string;
  /** 过渡期：旧 opc-capabilities 安装目录（dist/cli/opc-cap.js）。 */
  packageDir?: string;
  /** 能力包目录，透传给 opc-maintain --pack。 */
  packDir?: string;
  node?: string;
  maxConcurrent?: number;
  timeoutMs?: number;
  allowApplyForget?: boolean;
  log?: (line: string) => void;
}

export interface OpcMaintenance {
  descriptor: ExtensionDescriptor;
  handle: (command: ExtensionCommand) => Promise<ExtensionOutcome>;
}

export interface ExtensionOutcome {
  ok: boolean;
  result?: unknown;
  error?: NonNullable<ExtensionResultMessage['error']>;
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

function expandHome(value: string): string {
  if (value === '~') return homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(homedir(), value.slice(2));
  return value;
}

function resultError(code: string, message: string, retryable = false): ExtensionOutcome {
  return { ok: false, error: { code, message, retryable } };
}

function requireString(params: Record<string, unknown>, key: string): string {
  const value = params[key];
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${key} 必须是非空字符串`);
  return value;
}

function optionalString(params: Record<string, unknown>, key: string): string | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${key} 必须是非空字符串`);
  return value;
}

function optionalBool(params: Record<string, unknown>, key: string): boolean | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new Error(`${key} 必须是布尔值`);
  return value;
}

function optionalNumber(
  params: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${key} 必须是 ${min}..${max} 的数字`);
  }
  return Math.floor(value);
}

function stringArray(params: Record<string, unknown>, key: string, required = false): string[] {
  const value = params[key];
  if (value === undefined) {
    if (required) throw new Error(`${key} 必填`);
    return [];
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !item.trim())) {
    throw new Error(`${key} 必须是非空字符串数组`);
  }
  return value as string[];
}

function absolutePath(value: string, key: string): string {
  if (value.includes('\0')) throw new Error(`${key} 包含 NUL`);
  if (!isAbsolute(value)) throw new Error(`${key} 必须是绝对路径`);
  return resolve(value);
}

function assertAllowedKeys(params: Record<string, unknown>, allowed: string[]): void {
  const set = new Set(allowed);
  for (const key of Object.keys(params)) {
    if (!set.has(key)) throw new Error(`未知参数：${key}`);
  }
}

function parseScope(params: Record<string, unknown>, fallback = 'auto'): string {
  const scope = optionalString(params, 'scope') ?? fallback;
  if (!['auto', 'global', 'project'].includes(scope)) throw new Error('scope 非法');
  return scope;
}

function parseDeployEvents(stdout: string): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith('OPC_DEPLOY ')) continue;
    try {
      const value = JSON.parse(line.slice('OPC_DEPLOY '.length)) as unknown;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        events.push(value as Record<string, unknown>);
      }
    } catch {
      // 非 JSON 行忽略；真实失败由终态事件/退出码表达
    }
  }
  return events;
}

function jsonResult(stdout: string): unknown {
  const value = JSON.parse(stdout) as unknown;
  if (!value || typeof value !== 'object') throw new Error('CLI 未返回 JSON 对象');
  return value;
}

function deployOutcome(stdout: string, stderr: string, code: number): ExtensionOutcome {
  const events = parseDeployEvents(stdout);
  const fail = events.find((event) => event['phase'] === 'fail');
  if (fail) {
    const message = typeof fail['message'] === 'string' ? fail['message'] : '安装失败';
    const errorCode =
      message.includes('dev 安装已存在')
        ? 'dev_install_exists'
        : message.includes('lock')
          ? 'install_lock'
          : message.includes('sha256')
            ? 'checksum_mismatch'
            : message.includes('不一致')
              ? 'commit_mismatch'
              : 'internal';
    return resultError(errorCode, message);
  }
  const done = events.find((event) => event['phase'] === 'done' && event['ok'] === true);
  if (!done) {
    // opc-maintain 在进入安装流程前失败时只输出 JSON 信封，没有 OPC_DEPLOY。
    for (const line of stdout.trim().split(/\r?\n/).reverse()) {
      if (!line || line.startsWith('OPC_DEPLOY ')) continue;
      try {
        const parsed = JSON.parse(line) as {
          ok?: unknown;
          error?: { code?: unknown; message?: unknown; retryable?: unknown };
        };
        if (parsed.ok === false && parsed.error) {
          return resultError(
            typeof parsed.error.code === 'string' ? parsed.error.code : 'internal',
            typeof parsed.error.message === 'string' ? parsed.error.message : '维护命令失败',
            parsed.error.retryable === true,
          );
        }
      } catch {
        /* 继续尝试下一行 */
      }
    }
    return resultError('internal', stderr.trim() || `进程退出码 ${code}`);
  }
  const start = events.find((event) => event['phase'] === 'start');
  const release = events.find((event) => event['phase'] === 'release');
  const install = events.find((event) => event['phase'] === 'install');
  const warn = events.find((event) => event['phase'] === 'warn');
  return {
    ok: true,
    result: {
      ok: true,
      scope: start?.['scope'],
      release: start?.['release'],
      commit: start?.['ref'],
      releaseDir: release?.['releaseDir'],
      targets: install?.['targets'],
      cli: install?.['cli'],
      warnings: Array.isArray(warn?.['warnings']) ? warn['warnings'] : [],
      lines: events,
    },
  };
}

export function createOpcMaintenance(options: OpcMaintenanceOptions): OpcMaintenance | null {
  const node = options.node ? expandHome(options.node) : process.execPath;
  const maintainerDir = options.maintainerDir
    ? resolve(expandHome(options.maintainerDir))
    : undefined;
  const packageDir = options.packageDir ? resolve(expandHome(options.packageDir)) : undefined;
  const packDir = options.packDir ? resolve(expandHome(options.packDir)) : undefined;

  const maintainerEntry = maintainerDir
    ? join(maintainerDir, 'dist', 'cli', 'opc-maintain.js')
    : undefined;
  const legacyEntries = packageDir
    ? {
        opcCap: join(packageDir, 'dist', 'cli', 'opc-cap.js'),
        projectScan: join(packageDir, 'dist', 'cli', 'project-scan.js'),
        projectForget: join(packageDir, 'dist', 'cli', 'project-forget.js'),
      }
    : undefined;

  let mode: 'maintainer' | 'legacy' | null = null;
  if (maintainerEntry && existsSync(maintainerEntry)) mode = 'maintainer';
  else if (legacyEntries && Object.values(legacyEntries).every((entry) => existsSync(entry))) {
    mode = 'legacy';
  } else {
    const missing = [
      ...(maintainerEntry ? [`maintainer:${maintainerEntry}`] : []),
      ...(legacyEntries
        ? Object.entries(legacyEntries).map(([name, entry]) => `${name}:${entry}`)
        : []),
    ];
    options.log?.(
      `[opc-maintenance] 未启用：缺少维护入口${missing.length > 0 ? ` ${missing.join(', ')}` : ''}`,
    );
    return null;
  }

  const cwd = mode === 'maintainer' ? (maintainerDir as string) : (packageDir as string);

  if (mode === 'maintainer') {
    try {
      const stdout = execFileSync(
        node,
        [maintainerEntry as string, '--version', '--json'],
        { cwd, timeout: 5_000, encoding: 'utf8', windowsHide: true },
      );
      const parsed = JSON.parse(stdout) as {
        ok?: unknown;
        result?: {
          version?: unknown;
          contractVersions?: unknown;
          packSchemaVersions?: unknown;
        };
      };
      const result = parsed.result;
      const contracts = Array.isArray(result?.contractVersions)
        ? result.contractVersions.filter((item): item is number => typeof item === 'number')
        : [];
      const schemas = Array.isArray(result?.packSchemaVersions)
        ? result.packSchemaVersions.filter((item): item is number => typeof item === 'number')
        : [];
      if (parsed.ok !== true || !contracts.includes(1) || !schemas.includes(2)) {
        throw new Error('维护工具版本或契约不兼容');
      }
      options.log?.(
        `[opc-maintenance] 维护工具 ${String(result?.version ?? 'unknown')}（契约 v1 / pack v2）`,
      );
    } catch (error) {
      options.log?.(
        `[opc-maintenance] 未启用：版本握手失败（${(error as Error).message}）`,
      );
      return null;
    }
  }

  const timeoutMs = Math.max(5_000, Math.min(options.timeoutMs ?? 300_000, 1_800_000));
  const maxConcurrent = Math.max(1, Math.min(options.maxConcurrent ?? 1, 8));
  const allowApplyForget = options.allowApplyForget === true;
  let active = 0;
  const waiters: Array<() => void> = [];
  const cache = new Map<string, { at: number; promise: Promise<ExtensionOutcome> }>();
  const CACHE_TTL_MS = 10 * 60 * 1000;

  const withSlot = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= maxConcurrent) await new Promise<void>((resolve) => waiters.push(resolve));
    active += 1;
    try {
      return await fn();
    } finally {
      active -= 1;
      waiters.shift()?.();
    }
  };

  const run = (
    args: string[],
    timeout: number,
    extraEnv: Record<string, string> = {},
  ): Promise<RunResult> =>
    new Promise((resolve) => {
      execFile(
        node,
        args,
        {
          cwd,
          timeout,
          maxBuffer: 4 * 1024 * 1024,
          windowsHide: true,
          env: { ...process.env, ...extraEnv },
        },
        (error, stdout, stderr) => {
          const timedOut = Boolean(
            error && (error as NodeJS.ErrnoException & { killed?: boolean }).killed,
          );
          const code = typeof (error as { code?: unknown } | null)?.code === 'number'
            ? Number((error as { code: number }).code)
            : error
              ? 1
              : 0;
          resolve({
            code,
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? ''),
            timedOut,
          });
        },
      );
    });

  const parseEnvelope = (stdout: string): ExtensionOutcome => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(stdout) as unknown;
    } catch {
      return resultError('internal', '维护工具未返回有效 JSON');
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>;
      if (record['ok'] === false) {
        const error = record['error'];
        const detail =
          error && typeof error === 'object' && !Array.isArray(error)
            ? (error as Record<string, unknown>)
            : {};
        return resultError(
          typeof detail['code'] === 'string' ? detail['code'] : 'internal',
          typeof detail['message'] === 'string' ? detail['message'] : '维护命令失败',
          detail['retryable'] === true,
        );
      }
      if (record['ok'] === true && Object.hasOwn(record, 'result')) {
        return { ok: true, result: record['result'] };
      }
    }
    return { ok: true, result: parsed };
  };

  const execute = async (command: ExtensionCommand): Promise<ExtensionOutcome> => {
    if (command.extension !== OPC_EXTENSION_ID || command.extensionVersion !== OPC_EXTENSION_VERSION) {
      return resultError('extension_not_supported', '不支持的扩展或版本');
    }
    const method = command.extensionMethod as OpcMaintenanceMethod;
    if (!OPC_MAINTENANCE_METHODS.includes(method)) {
      return resultError('method_not_supported', `不支持的方法：${command.extensionMethod}`);
    }
    const params = command.params ?? {};
    const timeout = Math.max(5_000, Math.min(command.timeoutMs ?? timeoutMs, 1_800_000));

    try {
      assertAllowedKeys(params, method === 'capabilities.install'
        ? ['ref', 'commit', 'scope', 'project', 'targets', 'force']
        : method === 'capabilities.rollback'
          ? ['to', 'scope', 'project']
          : method === 'capabilities.status'
            ? ['scope', 'project']
            : method === 'projects.scan'
              ? ['roots', 'maxProjects', 'timeoutMs']
              : ['paths', 'sources', 'apply', 'backupDir']);

      const packArgs = packDir ? ['--pack', packDir] : [];
      let args: string[];
      let env: Record<string, string> = {};

      if (mode === 'maintainer') {
        const entry = maintainerEntry as string;
        if (method === 'capabilities.status') {
          const scope = parseScope(params);
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          args = [
            entry,
            'status',
            '--json',
            '--scope',
            scope,
            ...(project ? ['--project', project] : []),
          ];
        } else if (method === 'capabilities.install') {
          const ref = requireString(params, 'ref');
          if (ref === 'latest') throw new Error('ref 不允许 latest');
          const commit = requireString(params, 'commit');
          if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('commit 必须是 40 位小写十六进制');
          const scope = parseScope(params, 'auto');
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          const targets = optionalString(params, 'targets') ?? 'auto';
          args = [
            entry,
            'install',
            ...packArgs,
            '--ref',
            ref,
            '--commit',
            commit,
            '--scope',
            scope,
            '--targets',
            targets,
            '--jsonl',
            ...(project ? ['--project', project] : []),
            ...(optionalBool(params, 'force') ? ['--force'] : []),
          ];
        } else if (method === 'capabilities.rollback') {
          const scope = parseScope(params);
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          const to = optionalString(params, 'to');
          args = [
            entry,
            'rollback',
            ...(to ? ['--to', to] : []),
            '--scope',
            scope,
            ...(project ? ['--project', project] : []),
            '--jsonl',
          ];
        } else if (method === 'projects.scan') {
          const roots = stringArray(params, 'roots').map((root) => absolutePath(root, 'roots'));
          const maxProjects = optionalNumber(params, 'maxProjects', 1, 5_000);
          const scanTimeout = optionalNumber(params, 'timeoutMs', 500, 120_000);
          args = [
            entry,
            'scan',
            ...packArgs,
            '--json',
            ...roots.flatMap((root) => ['--roots', root]),
            ...(maxProjects !== undefined ? ['--max-projects', String(maxProjects)] : []),
            ...(scanTimeout !== undefined ? ['--timeout-ms', String(scanTimeout)] : []),
          ];
        } else {
          const paths = stringArray(params, 'paths', true).map((path) => absolutePath(path, 'paths'));
          const sources = stringArray(params, 'sources');
          const apply = optionalBool(params, 'apply') === true;
          if (apply && !allowApplyForget) {
            return resultError('permission_denied', 'projects.forget apply 未在本地启用');
          }
          const backupDir = optionalString(params, 'backupDir');
          args = [
            entry,
            'forget',
            ...paths.flatMap((path) => ['--path', path]),
            ...(sources.length > 0 ? ['--source', sources.join(',')] : ['--source', 'all']),
            ...(apply ? ['--apply'] : []),
            ...(backupDir ? ['--backup-dir', backupDir] : []),
            '--json',
          ];
          env = { OPC_ALLOW_APPLY_FORGET: apply && allowApplyForget ? '1' : '0' };
        }
      } else {
        const entries = legacyEntries as NonNullable<typeof legacyEntries>;
        if (method === 'capabilities.status') {
          const scope = parseScope(params);
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          args = [
            entries.opcCap,
            'status',
            '--json',
            '--scope',
            scope,
            ...(project ? ['--project', project] : []),
          ];
        } else if (method === 'capabilities.install') {
          const ref = requireString(params, 'ref');
          if (ref === 'latest') throw new Error('ref 不允许 latest');
          const commit = requireString(params, 'commit');
          if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('commit 必须是 40 位小写十六进制');
          const scope = parseScope(params, 'auto');
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          const targets = optionalString(params, 'targets') ?? 'auto';
          args = [
            entries.opcCap,
            'install',
            '--ref',
            ref,
            '--commit',
            commit,
            '--scope',
            scope,
            '--repo',
            packageDir as string,
            '--targets',
            targets,
            '--jsonl',
            ...(project ? ['--project', project] : []),
            ...(optionalBool(params, 'force') ? ['--force'] : []),
          ];
        } else if (method === 'capabilities.rollback') {
          const scope = parseScope(params);
          const project = optionalString(params, 'project');
          if (project && !isAbsolute(project)) throw new Error('project 必须是绝对路径');
          const to = optionalString(params, 'to');
          args = [
            entries.opcCap,
            'rollback',
            ...(to ? ['--to', to] : []),
            '--scope',
            scope,
            ...(project ? ['--project', project] : []),
            '--jsonl',
          ];
        } else if (method === 'projects.scan') {
          const roots = stringArray(params, 'roots').map((root) => absolutePath(root, 'roots'));
          const maxProjects = optionalNumber(params, 'maxProjects', 1, 5_000);
          const scanTimeout = optionalNumber(params, 'timeoutMs', 500, 120_000);
          args = [
            entries.projectScan,
            '--format',
            'json',
            ...roots.flatMap((root) => ['--roots', root]),
            ...(maxProjects !== undefined ? ['--max-projects', String(maxProjects)] : []),
            ...(scanTimeout !== undefined ? ['--timeout-ms', String(scanTimeout)] : []),
          ];
        } else {
          const paths = stringArray(params, 'paths', true).map((path) => absolutePath(path, 'paths'));
          const sources = stringArray(params, 'sources');
          const apply = optionalBool(params, 'apply') === true;
          if (apply && !allowApplyForget) {
            return resultError('permission_denied', 'projects.forget apply 未在本地启用');
          }
          const backupDir = optionalString(params, 'backupDir');
          args = [
            entries.projectForget,
            ...paths.flatMap((path) => ['--path', path]),
            ...(sources.length > 0 ? ['--source', sources.join(',')] : ['--source', 'all']),
            ...(apply ? ['--apply'] : []),
            ...(backupDir ? ['--backup-dir', backupDir] : []),
            '--json',
          ];
        }
      }

      const result = await run(args, timeout, env);
      if (result.timedOut) return resultError('timeout', '维护命令超时');
      if (method === 'capabilities.install' || method === 'capabilities.rollback') {
        return deployOutcome(result.stdout, result.stderr, result.code);
      }

      if (mode === 'maintainer') {
        const outcome = parseEnvelope(result.stdout);
        if (!outcome.ok) return outcome;
        if (result.code !== 0) {
          return resultError('internal', result.stderr.trim() || `进程退出码 ${result.code}`);
        }
        return outcome;
      }
      if (result.code !== 0) {
        return resultError('internal', result.stderr.trim() || `进程退出码 ${result.code}`);
      }
      return { ok: true, result: jsonResult(result.stdout) };
    } catch (error) {
      return resultError('invalid_request', (error as Error).message);
    }
  };

  const handle = (command: ExtensionCommand): Promise<ExtensionOutcome> => {
    const now = Date.now();
    for (const [key, entry] of cache) {
      if (now - entry.at > CACHE_TTL_MS) cache.delete(key);
    }
    const key = `${command.extension}:${command.extensionVersion}:${command.extensionMethod}:${command.requestId}`;
    const cached = cache.get(key);
    if (cached) return cached.promise;
    const promise = withSlot(() => execute(command));
    cache.set(key, { at: now, promise });
    return promise;
  };

  return {
    descriptor: {
      id: OPC_EXTENSION_ID,
      version: OPC_EXTENSION_VERSION,
      methods: [...OPC_MAINTENANCE_METHODS],
    },
    handle,
  };
}

export function scopeForOpcMethod(method: string): string | undefined {
  return METHOD_SCOPES[method as OpcMaintenanceMethod];
}
