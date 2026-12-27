import { exec } from 'node:child_process';
import type { Server } from 'node:http';
import pkg from '../package.json';
import { envPort, ServerSchema, serverConfig, userInfo } from './config';
import { createApp } from './node/createApp';
import { autoOpenExplorer } from './node/openExplorer';
import { createAxiosLegacyTransport } from './node/request';
import { shouldCheckLatestVersion } from './node/updateCheck';
import { configureAuthSessionPersistence } from './services/auth/fileAuthSessionRepository';
import qrLoginService from './services/auth/qrLogin.node';
import { setLegacyHttpTransport } from './services/httpTransport';
import { logger, loggerState } from './util/logger';

// Node 的启动入口：加载即监听，端口和存储位置读环境变量，用全局登录服务。
// 中间件和路由在 node/createApp.ts。
const checkedPort = ServerSchema.shape.port.safeParse(envPort);
if (!checkedPort.success) {
  logger.error('[ConfigManager] Configuration validation failed:', checkedPort.error);
  process.exit(1);
}

setLegacyHttpTransport(createAxiosLegacyTransport());

logger.info('\n🥳🎉 We had supported config the user cookies. \n');

if (!(userInfo.loginUin || userInfo.uin)) {
  logger.info(
    `😔 The configuration loginUin or your cookie in file config/user-info has not configured. \n`,
  );
}

if (!userInfo.cookie) {
  logger.info(`😔 The configuration cookie in file config/user-info has not configured. \n`);
}

if (shouldCheckLatestVersion()) {
  // 查本包自己的名字：fork 之后再查上游的 `qq-music-api` 只会得到无关的版本号。
  const versionCheckProcess = exec(`npm info ${pkg.name} version`, (err, stdout) => {
    if (!err) {
      const version = stdout.trim();
      if (pkg.version < version) {
        logger.info(
          `Current Version: ${version}, Local Version: ${pkg.version}, Please update it.`,
        );
      }
    }
  });

  versionCheckProcess.unref();
}

// Composition-root wiring: pick the session repository from the environment before the server
// can answer anything. Not set means the packaged in-memory default, exactly as before.
configureAuthSessionPersistence();

const app = createApp({ service: qrLoginService });

// 导出 http server 句柄：进程内嵌方（例如 Electron 主进程 require 打包产物）需要等 'listening'
// 才能确认端口真的绑上，并挂 'error' 监听避免绑定失败变成未处理异常；退出时也要能主动 close。
// 直接 require 本文件的普通用法不受影响。测试环境不监听，导出 null。
export const server: Server | null = loggerState.isTestEnv
  ? null
  : app.listen(serverConfig.port, () => {
      logger.info(`server running @ http://localhost:${serverConfig.port}`);
      autoOpenExplorer(serverConfig.port);
    });

// Embedding hosts configure credential persistence through the package root; keeping this as a
// narrow repository hook avoids exporting the login service itself or any credential over HTTP.
export { configureAuthSessionRepository } from './services/auth/qrLogin.node';

export default app;
