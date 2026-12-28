import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createNodeQrLoginService } from '../services/auth/nodeLoginService';
import type {
  AuthSessionRepository,
  LoginFailureReport as InternalLoginFailureReport,
} from '../services/auth/qrLogin';
import { claimRepository, releaseRepository } from '../services/auth/repositoryOwner';
import { setLegacyHttpTransport } from '../services/httpTransport';
import { addLogSink, logger } from '../util/logger';
import { createApp } from './createApp';
import { createAxiosLegacyTransport } from './request';

// src/node/index.ts
//
// 嵌入 Node 或 Electron 主进程的正式入口（`./node`）。加载时不监听、不读端口；每次启动是独立的实例，
// 各有自己的登录服务，关掉之后可以再开。对外的类型手写在 types/node.d.ts，两边由
// tests/types/node-contract.test.ts 比对。

export type QQMusicApiLoginFailure = InternalLoginFailureReport;

export interface QQMusicApiAuthEvent {
  level: 'info' | 'warn' | 'error';
  event: string;
  details?: unknown;
}

export interface QQMusicApiOptions {
  port?: number;
  host?: string;
  deviceStatePath?: string | null;
  sessionRepository?: AuthSessionRepository;
  unverifiedWritesEnabled?: boolean;
  onLoginFailure?: (failure: QQMusicApiLoginFailure) => void;
  onAuthEvent?: (event: QQMusicApiAuthEvent) => void;
}

export interface QQMusicApiInstance {
  readonly port: number;
  readonly server: Server;
  close(): Promise<void>;
}

const watchAuthEvents = (onAuthEvent: QQMusicApiOptions['onAuthEvent']): (() => void) =>
  onAuthEvent
    ? addLogSink((level, [event, details]) => {
        if (level === 'debug' || typeof event !== 'string' || !event.startsWith('qq-auth.')) return;
        const result = onAuthEvent({ level, event, ...(details === undefined ? {} : { details }) });
        void Promise.resolve(result).catch(() => undefined);
      })
    : () => undefined;

export const startQQMusicApi = async (
  options: QQMusicApiOptions = {},
): Promise<QQMusicApiInstance> => {
  const repository = options.sessionRepository;
  const owner = {};
  if (repository) claimRepository(repository, owner);
  let stopWatching: () => void = () => undefined;
  try {
    setLegacyHttpTransport(createAxiosLegacyTransport());
    // 先旁听再建登录服务：读取已保存的会话时发生的事也要让宿主知道。
    stopWatching = watchAuthEvents(options.onAuthEvent);
    const service = createNodeQrLoginService(options);
    const app = createApp({
      service,
      unverifiedWritesEnabled: options.unverifiedWritesEnabled === true,
    });
    const server = await new Promise<Server>((resolve, reject) => {
      const starting = app.listen(options.port ?? 0, options.host ?? '127.0.0.1');
      starting.once('error', reject);
      starting.once('listening', () => {
        starting.off('error', reject);
        resolve(starting);
      });
    });
    // 开始监听之后再出的错只记日志，不能变成宿主进程的未处理异常。
    server.on('error', (error) => logger.error('server.error', { name: error.name }));

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      service.closeQrSessions();
      stopWatching();
    };
    // 宿主可能在保存会话的途中关闭；等服务器关完才释放仓库，新实例不会读到还没撤销的登录。
    server.once('close', () => {
      cleanup();
      if (repository) releaseRepository(repository, owner);
    });
    let closing: Promise<void> | undefined;
    const close = () => {
      closing ??= new Promise<void>((resolve) => {
        cleanup();
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
      return closing;
    };
    return { port: (server.address() as AddressInfo).port, server, close };
  } catch (error) {
    stopWatching();
    if (repository) releaseRepository(repository, owner);
    throw error;
  }
};
