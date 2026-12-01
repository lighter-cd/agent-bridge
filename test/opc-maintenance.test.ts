import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOpcMaintenance,
  scopeForOpcMethod,
} from '../src/adapters/opc-maintenance.js';

const homes: string[] = [];

async function makePackage(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'opc-maintenance-test-'));
  homes.push(root);
  const cli = join(root, 'dist', 'cli');
  await mkdir(cli, { recursive: true });
  const script = `
const fs = require('node:fs');
const path = require('node:path');
const [cmd, ...args] = process.argv.slice(2);
const counter = path.join(__dirname, '..', '..', 'counter');
if (cmd === 'status') {
  console.log(JSON.stringify({ ok: true, scope: 'project' }));
} else if (cmd === 'install') {
  fs.appendFileSync(counter, 'x');
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'start', ref: 'dev', release: '0.1.0', scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'release', ok: true, releaseDir: '/tmp/releases/dev' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'install', ok: true, targets: ['opencode'], cli: true, scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'done', ok: true }));
} else if (cmd === 'rollback') {
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'start', ref: 'dev', release: '0.1.0', scope: 'project' }));
  console.log('OPC_DEPLOY ' + JSON.stringify({ phase: 'done', ok: true }));
} else if (cmd === 'scan') {
  console.log(JSON.stringify({ kind: 'scan', version: 1, projects: [] }));
} else if (cmd === 'forget') {
  console.log(JSON.stringify({ kind: 'forget', version: 1, apply: true, sources: [] }));
} else {
  process.exit(2);
}
`;
  await writeFile(join(cli, 'opc-cap.js'), script);
  await writeFile(
    join(cli, 'project-scan.js'),
    `const [cmd] = process.argv.slice(2); console.log(JSON.stringify({ kind: 'scan', version: 1, projects: [] }));`,
  );
  await writeFile(
    join(cli, 'project-forget.js'),
    `const [cmd] = process.argv.slice(2); console.log(JSON.stringify({ kind: 'forget', version: 1, apply: process.argv.includes('--apply'), sources: [] }));`,
  );
  return root;
}

afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

describe('opc maintenance executor', () => {
  it('declares only the opc extension and executes fixed entrypoints', async () => {
    const packageDir = await makePackage();
    const executor = createOpcMaintenance({
      packageDir,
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
    expect(await readFile(join(packageDir, 'counter'), 'utf8')).toBe('x');

    const duplicate = await executor!.handle({
      type: 'extension',
      extension: 'opc',
      extensionVersion: 1,
      extensionMethod: 'capabilities.install',
      requestId: 'req_install',
      params: { ref: 'dev', commit: 'a'.repeat(40), scope: 'project', project: '/tmp/project' },
    });
    expect(duplicate).toEqual(install);
    expect(await readFile(join(packageDir, 'counter'), 'utf8')).toBe('x');
  });

  it('rejects unknown methods, invalid params, and apply without local permission', async () => {
    const packageDir = await makePackage();
    const executor = createOpcMaintenance({
      packageDir,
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

  it('returns null when the package entries are missing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'opc-maintenance-missing-'));
    homes.push(root);
    const executor = createOpcMaintenance({ packageDir: root });
    expect(executor).toBeNull();
  });
});
