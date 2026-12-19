import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT_PATH = resolve(__dirname, '../../../infrastructure/scripts/create-users.sh');
const WINDOWS_GIT_BASH = process.platform === 'win32'
  ? [
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
      join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Git', 'usr', 'bin', 'bash.exe'),
    ].find(existsSync)
  : undefined;
const BASH = WINDOWS_GIT_BASH ?? 'bash';
const BASH_DIR = WINDOWS_GIT_BASH ? dirname(WINDOWS_GIT_BASH) : undefined;

function testPath(mockBinDir: string): string {
  return [mockBinDir, BASH_DIR, process.env.PATH].filter(Boolean).join(delimiter);
}

function setupMockAws(options: {
  hasCustomCenterId: boolean;
  existingUsers: string[];
}): { binDir: string; logFile: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'blanket-run-cognito-test-'));
  const logFile = join(dir, 'aws-calls.log');
  const awsScript = join(dir, 'aws');

  const schemaOutput = options.hasCustomCenterId
    ? 'sub\temail\tcustom:centerId'
    : 'sub\temail';

  writeFileSync(
    awsScript,
    `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${logFile}"
subcmd="\${2:-}"
case "$subcmd" in
  describe-user-pool)
    printf '%s\\n' "${schemaOutput}"
    ;;
  admin-get-user)
    username=""
    for ((i=1; i<=$#; i++)); do
      if [[ "\${!i}" == "--username" ]]; then
        next=$((i+1))
        username="\${!next}"
      fi
    done
    for existing in ${options.existingUsers.map((u) => `"${u}"`).join(' ')}; do
      if [[ "$username" == "$existing" ]]; then
        exit 0
      fi
    done
    exit 254
    ;;
  admin-create-user|admin-update-user-attributes|admin-set-user-password|admin-add-user-to-group)
    exit 0
    ;;
  *)
    echo "Unexpected aws subcommand: $*" >&2
    exit 1
    ;;
esac
`,
    'utf8',
  );
  chmodSync(awsScript, 0o755);

  return {
    binDir: dir,
    logFile,
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe('Cognito create-users.sh provisioning script', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it('fails clearly when UserPool schema does not define custom:centerId', () => {
    const mock = setupMockAws({ hasCustomCenterId: false, existingUsers: [] });
    cleanups.push(mock.cleanup);

    let stderr = '';
    let status = 0;
    try {
      execFileSync(BASH, [SCRIPT_PATH], {
        env: {
          ...process.env,
          PATH: testPath(mock.binDir),
          USER_POOL_ID: 'ap-south-1_testPool',
          DEV_PASSWORD: 'TempPassword123!',
        },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      const err = error as { status?: number; stderr?: string };
      status = err.status ?? 1;
      stderr = err.stderr ?? '';
    }

    expect(status).toBe(1);
    expect(stderr).toContain('custom:centerId');
    expect(stderr).toContain('sam deploy');
  });

  it('creates missing users, updates existing users, and assigns custom:centerId to CENTRE_OPERATOR', () => {
    const mock = setupMockAws({
      hasCustomCenterId: true,
      existingUsers: ['centre@blanketrun.local', 'admin@blanketrun.local'],
    });
    cleanups.push(mock.cleanup);

    const stdout = execFileSync(BASH, [SCRIPT_PATH], {
      env: {
        ...process.env,
        PATH: testPath(mock.binDir),
        USER_POOL_ID: 'ap-south-1_testPool',
        DEV_PASSWORD: 'TempPassword123!',
        CENTRE_OPERATOR_CENTER_ID: 'C102',
      },
      encoding: 'utf8',
    });

    expect(stdout).toContain('created donor@blanketrun.local');
    expect(stdout).toContain('updated centre@blanketrun.local');
    expect(stdout).toContain('created shelter@blanketrun.local');
    expect(stdout).toContain('created volunteer@blanketrun.local');
    expect(stdout).toContain('updated admin@blanketrun.local');

    const calls = readFileSync(mock.logFile, 'utf8');
    expect(calls).toContain(
      'admin-update-user-attributes --user-pool-id ap-south-1_testPool --username centre@blanketrun.local --user-attributes Name=email,Value=centre@blanketrun.local Name=email_verified,Value=true Name=custom:centerId,Value=C102',
    );
    expect(calls).toContain('admin-create-user --user-pool-id ap-south-1_testPool --username donor@blanketrun.local');
    expect(calls).toContain('admin-add-user-to-group --user-pool-id ap-south-1_testPool --username centre@blanketrun.local --group-name CENTRE_OPERATOR');
  });

  it('rejects invalid CENTRE_OPERATOR_CENTER_ID format before calling AWS', () => {
    const mock = setupMockAws({ hasCustomCenterId: true, existingUsers: [] });
    cleanups.push(mock.cleanup);

    let stderr = '';
    let status = 0;
    try {
      execFileSync(BASH, [SCRIPT_PATH], {
        env: {
          ...process.env,
          PATH: testPath(mock.binDir),
          USER_POOL_ID: 'ap-south-1_testPool',
          DEV_PASSWORD: 'TempPassword123!',
          CENTRE_OPERATOR_CENTER_ID: 'invalid space',
        },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (error) {
      const err = error as { status?: number; stderr?: string };
      status = err.status ?? 1;
      stderr = err.stderr ?? '';
    }

    expect(status).toBe(1);
    expect(stderr).toContain('CENTRE_OPERATOR_CENTER_ID');
  });
});
