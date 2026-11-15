/**
 * Runs vitest with a normalised working directory.
 *
 * On Windows, a lowercase drive letter in the shell's working directory
 * (e.g. "c:\\proj", which Git Bash / some IDE terminals produce) breaks
 * vitest's project lookup with "Cannot read properties of undefined
 * (reading 'config')". Starting the child shell in the same directory with an
 * uppercase drive letter fixes it; other platforms are unaffected.
 */
import { spawnSync } from 'node:child_process';

let cwd = process.cwd();
if (process.platform === 'win32' && /^[a-z]:/.test(cwd)) cwd = cwd[0].toUpperCase() + cwd.slice(1);

const args = process.argv.slice(2).map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
const result = spawnSync(`npx vitest run ${args.join(' ')}`.trim(), { cwd, stdio: 'inherit', shell: true });
process.exit(result.status ?? 1);
