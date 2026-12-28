import { spawnSync } from 'node:child_process';

it.each([
  ['onAuthEvent', 'sync'],
  ['onAuthEvent', 'async'],
  ['onLoginFailure', 'sync'],
  ['onLoginFailure', 'async'],
] as const)('%s 的 %s 失败不影响宿主', (callback, mode) => {
  const failing =
    mode === 'sync'
      ? '() => { throw new Error("fixture"); }'
      : 'async () => { throw new Error("fixture"); }';
  const code =
    callback === 'onAuthEvent'
      ? `const { startQQMusicApi } = require('./src/node');
       const { logger } = require('./src/util/logger');
       (async () => {
         const api = await startQQMusicApi({ deviceStatePath: null, onAuthEvent: ${failing} });
         logger.info('qq-auth.fixture', { fixture: true });
         await new Promise((resolve) => setTimeout(resolve, 10));
         await api.close();
       })();`
      : `const { createQrLoginService } = require('./src/services/auth/qrLogin');
       const service = createQrLoginService({ onLoginFailure: ${failing} });
       const result = service.failBootstrap(new Error('fixture'), 'device-bootstrap');
       if (result.message !== 'Unable to start QR login') throw new Error('wrong result');
       setTimeout(() => {}, 10);`;
  const result = spawnSync(
    process.execPath,
    ['--unhandled-rejections=strict', '-r', 'ts-node/register/transpile-only', '-e', code],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 15000,
      env: { ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'silent' },
    },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});
