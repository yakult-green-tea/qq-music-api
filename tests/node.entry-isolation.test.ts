import { spawnSync } from 'node:child_process';
import type { Context } from 'koa';
import { operationRequestOf } from '../src/controllers/operation';

it('没有注入登录服务时明确报错', async () => {
  await expect(operationRequestOf({} as Context).service()).rejects.toThrow('未注入登录服务');
});

it('加载新入口不会加载旧入口或全局登录单例', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-r',
      'ts-node/register/transpile-only',
      '-e',
      `require('./src/node');
     const loaded = Object.keys(require.cache).filter((name) => /[\\\\/](app|qrLogin\\.node)\\.ts$/.test(name));
     if (loaded.length) { console.error(loaded); process.exit(1); }`,
    ],
    { cwd: process.cwd(), encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
});

it('新入口之后的旧入口读取最新端口和设备文件', () => {
  const result = spawnSync(
    process.execPath,
    [
      '-r',
      'ts-node/register/transpile-only',
      '-e',
      `const fs = require('node:fs');
     const path = require('node:path');
     const os = require('node:os');
     const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-entry-'));
     const exists = fs.existsSync;
     const seen = [];
     fs.existsSync = function (file) { seen.push(String(file)); return exists.apply(this, arguments); };
     let port;
     require('koa').prototype.listen = function (value) { port = value; return {}; };
     try {
       require('./src/node');
       process.env.PORT = '39231';
       process.env.QQ_AUTH_STATE_PATH = path.join(directory, 'device.json');
       require('./src/app');
       require('./src/services/auth/qrLogin.node').qrLoginService.deviceStore.get();
       if (port !== 39231 || !seen.includes(process.env.QQ_AUTH_STATE_PATH)) process.exitCode = 1;
     } finally { fs.rmSync(directory, { recursive: true, force: true }); }`,
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'production',
        JEST_WORKER_ID: '',
        QQ_DISABLE_UPDATE_CHECK: 'true',
      },
      timeout: 20000,
    },
  );
  expect(result.status).toBe(0);
});

it.each(['abc', '0', '-1'])('无效端口 %s 在初始化其他模块前退出', (port) => {
  const result = spawnSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', 'src/app.ts'],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env, PORT: port, NODE_ENV: 'production', JEST_WORKER_ID: '' },
    },
  );
  const output = result.stdout + result.stderr;
  expect(result.status).toBe(1);
  expect(output).toMatch(/"path":\s*\[\s*"server",\s*"port"\s*\]/);
  expect(output).not.toContain('Config loaded and validated successfully');
  expect(output).not.toContain('qq-auth.auth-session.ready');
});
