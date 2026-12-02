import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOpcMaintenance,
  scopeForOpcMethod,
} from '../src/adapters/opc-maintenance.js';

const homes: string[] = [];

async function makeMaintainer(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'opc-maintainer-test-'));
  homes.push(root);
  const cli = join(root, 'dist', 'cli');
  await mkdir(cli, { recursive: true });
  const script = `
const fs = require('node:fs');
const path = require('node:path');
const [cmd, ...args] = process.argv.slice(2);
const counter = path.join(__dirname, '..', '..', 'counter');
if (cmd === 'status') {
  console.log(JSON.stringify({
    ok: true,
    command: 'status',
    result: { ok: true, scope: args.includes('--scope') ? args[args.indexOf('--scope') + 1] : 'auto' },
  }));
} else if (cmd === 'install') {
  if (process.env.FAKE_INSTALL_ERROR === '1') {
    console.log(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'pack missing' } }));
    process.exit(7);
  }
  fs.appendFileSync(counter, 'x');
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'start', ref: 'dev', release: '0.1.0', scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'release', ok: true, releaseDir: '/tmp/releases/dev' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'install', ok: true, targets: ['opencode'], cli: true, scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'done', ok: true }));
} else if (cmd === 'rollback') {
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'start', ref: 'dev', release: '0.1.0', scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'done', ok: true }));
} else if (cmd === 'scan') {
  console.log(JSON.stringify({
    ok: true,
    command: 'scan',
    result: { kind: 'scan', version: 1, projects: [], pack: args.includes('--pack') },
  }));
} else if (cmd === 'forget') {
  console.log(JSON.stringify({
    ok: true,
    command: 'forget',
    result: {
      kind: 'forget',
      version: 1,
      apply: args.includes('--apply'),
      allow: process.env.OPC_ALLOW_APPLY_FORGET === '1',
      sources: [],
    },
  }));
} else if (cmd === '--version' || cmd === 'version') {
  const incompatible = process.env.FAKE_INCOMPATIBLE === '1';
  console.log(JSON.stringify({
    ok: true,
    command: 'version',
    result: {
      version: '0.1.0',
      contractVersions: incompatible ? [2] : [1],
      packSchemaVersions: [1, 2],
    },
  }));
} else {
  process.exit(2);
}
`;
  await writeFile(join(cli, 'opc-maintain.js'), script);
  return root;
}

async function makeLegacyPackage(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'opc-legacy-test-'));
  homes.push(root);
  const cli = join(root, 'dist', 'cli');
  await mkdir(cli, { recursive: true });
  await writeFile(
    join(cli, 'opc-cap.js'),
    `const [cmd] = process.argv.slice(2);
if (cmd === 'status') console.log(JSON.stringify({ ok: true, scope: 'project' }));
else if (cmd === 'install' || cmd === 'rollback') {
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'start', ref: 'dev', release: '0.1.0', scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'done', ok: true }));
} else process.exit(2);`,
  );
  await writeFile(
    join(cli, 'project-scan.js'),
    `console.log(JSON.stringify({ kind: 'scan', version: 1, projects: [] }));`,
  );
  await writeFile(
    join(cli, 'project-forget.js'),
    `console.log(JSON.stringify({ kind: 'forget', version: 1, apply: process.argv.includes('--apply'), sources: [] }));`,
  );
  return root;
}

afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

describe('opc maintenance executor', () => {
  it('declares only the opc extension and executes the maintainer entrypoint', async () => {
    const maintainerDir = await makeMaintainer();
    const executor = createOpcMaintenance({
      maintainerDir,
      packDir: '/tmp/pack',
      node: process.execPath,
      allowApplyForget: false,
    });
    expect(executor?.descriptor).toMatchObject({ id: 'opc', version: 1 });
    expect(executor?.descriptor.methods).toHaveLength(5);
    expect(scopeForOpcMethod('capabilities.install')).toBe('device:maintain');
    expect(scopeForOpcMethod('projects.scan')).toBe('device:read');

    const status = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.status',
      requestId: 'req_status',
      params: { scope: 'project', project: '/tmp/project' },
    });
    expect(status.ok).toBe(true);
    expect(status.result).toMatchObject({ ok: true, scope: 'project' });

    const install = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.install',
      requestId: 'req_install',
      params: { ref: 'dev', commit: 'a'.repeat(40), scope: 'project', project: '/tmp/project' },
    });
    expect(install.ok).toBe(true);
    expect(install.result).toMatchObject({ ok: true, scope: 'project', targets: ['opencode'] });
    expect(await readFile(join(maintainerDir, 'counter'), 'utf8')).toBe('x');

    const duplicate = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.install',
      requestId: 'req_install',
      params: { ref: 'dev', commit: 'a'.repeat(40), scope: 'project', project: '/tmp/project' },
    });
    expect(duplicate).toEqual(install);
    expect(await readFile(join(maintainerDir, 'counter'), 'utf8')).toBe('x');

    const scan = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'projects.scan',
      requestId: 'req_scan',
      params: { roots: ['/tmp/project'] },
    });
    expect(scan.ok).toBe(true);
    expect(scan.result).toMatchObject({ kind: 'scan', pack: true });
  });

  it('passes the local apply switch to the maintainer', async () => {
    const maintainerDir = await makeMaintainer();
    const executor = createOpcMaintenance({
      maintainerDir,
      allowApplyForget: true,
      node: process.execPath,
    });
    const result = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'projects.forget',
      requestId: 'req_forget_ok',
      params: { paths: ['/tmp/project'], apply: true },
    });
    expect(result.ok).toBe(true);
    expect(result.result).toMatchObject({ apply: true, allow: true });
  });

  it('rejects unknown methods, invalid params, and apply without local permission', async () => {
    const maintainerDir = await makeMaintainer();
    const executor = createOpcMaintenance({
      maintainerDir,
      node: process.execPath,
      allowApplyForget: false,
    });

    const unknown = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'projects.nope',
      requestId: 'req_unknown',
    });
    expect(unknown).toMatchObject({ ok: false, error: { code: 'method_not_supported' } });

    const invalid = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.install',
      requestId: 'req_invalid',
      params: { ref: 'latest', commit: 'abc' },
    });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'invalid_request' } });

    const denied = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'projects.forget',
      requestId: 'req_forget',
      params: { paths: ['/tmp/project'], apply: true },
    });
    expect(denied).toMatchObject({ ok: false, error: { code: 'permission_denied' } });
  });

  it('falls back to the legacy opc-capabilities package', async () => {
    const packageDir = await makeLegacyPackage();
    const executor = createOpcMaintenance({
      packageDir,
      node: process.execPath,
    });
    expect(executor).not.toBeNull();
    const status = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.status',
      requestId: 'req_legacy_status',
      params: { scope: 'project' },
    });
    expect(status.ok).toBe(true);
    expect(status.result).toMatchObject({ ok: true, scope: 'project' });
  });

  it('maps a preflight install JSON error without OPC_DEPLOY events', async () => {
    const maintainerDir = await makeMaintainer();
    const executor = createOpcMaintenance({ maintainerDir, node: process.execPath });
    const previous = process.env['FAKE_INSTALL_ERROR'];
    process.env['FAKE_INSTALL_ERROR'] = '1';
    try {
      const result = await executor!.handle({
        type: 'extension',
        extension: 'opc',
        extensionVersion: 1,
        extensionMethod: 'capabilities.install',
        requestId: 'req_install_error',
        params: { ref: 'dev', commit: 'a'.repeat(40) },
      });
      expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
    } finally {
      if (previous === undefined) delete process.env['FAKE_INSTALL_ERROR'];
      else process.env['FAKE_INSTALL_ERROR'] = previous;
    }
  });

  it('returns null when the maintainer rejects the version handshake', async () => {
    const maintainerDir = await makeMaintainer();
    const previous = process.env['FAKE_INCOMPATIBLE'];
    process.env['FAKE_INCOMPATIBLE'] = '1';
    try {
      const executor = createOpcMaintenance({ maintainerDir });
      expect(executor).toBeNull();
    } finally {
      if (previous === undefined) delete process.env['FAKE_INCOMPATIBLE'];
      else process.env['FAKE_INCOMPATIBLE'] = previous;
    }
  });

  it('returns null when the maintainer entrypoint is missing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opc-maintenance-missing-'));
    homes.push(root);
    const executor = createOpcMaintenance({ maintainerDir: root });
    expect(executor).toBeNull();
  });
});
