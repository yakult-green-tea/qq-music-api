import type { Server } from 'node:http';
import type { AuthSessionRecord, AuthSessionRepository } from './root';

/**
 * `./node` 的公开契约，手写固定，和源码由 `tests/types/node-contract.test.ts` 比对。
 * 加载这个入口不会启动服务；每次调用 `startQQMusicApi` 得到一个独立的实例。
 */

export type { AuthSessionRecord, AuthSessionRepository };

export interface QQMusicApiLoginFailure {
  /** `bootstrap`：二维码还没建出来就失败；`session`：某一次扫码失败。 */
  kind: 'bootstrap' | 'session';
  /** 失败的阶段，和 HTTP 回应里的 `failureStage` 是同一套词。 */
  stage: string;
  /** 登录通道，只有 `session` 有。 */
  channel?: string;
  /** 失败前这次扫码的状态，只有 `session` 有。 */
  state?: string;
  /** 原始错误。可能带着请求头和 Cookie，只挑需要的字段记录，不要整个序列化。 */
  error: unknown;
}

export interface QQMusicApiAuthEvent {
  level: 'info' | 'warn' | 'error';
  /** `qq-auth.` 开头的事件名。 */
  event: string;
  details?: unknown;
}

export interface QQMusicApiOptions {
  /** 监听端口。默认 `0`，由系统挑一个空闲的。 */
  port?: number;
  /** 监听地址。默认 `127.0.0.1`，只有本机能连。 */
  host?: string;
  /** 设备标识文件的路径，`null` 只放内存。不给就照 `QQ_AUTH_STATE_PATH`。 */
  deviceStatePath?: string | null;
  /** 保存登录会话的仓库。不给就只放内存，关闭后要重新登录；不能与根入口或其他实例共用。 */
  sessionRepository?: AuthSessionRepository;
  /** 开放还没用真实账号验证过的写入接口，默认关闭；不读环境变量。 */
  unverifiedWritesEnabled?: boolean;
  /** 登录失败时收到原始错误，用来写诊断。 */
  onLoginFailure?: (failure: QQMusicApiLoginFailure) => void;
  /** 收到 `qq-auth.*` 日志事件。同一进程的多个实例共用日志，彼此的事件都会收到。 */
  onAuthEvent?: (event: QQMusicApiAuthEvent) => void;
}

export interface QQMusicApiInstance {
  /** 实际监听的端口。 */
  readonly port: number;
  /** 直接关闭服务器也会停止扫码、停止旁听并释放会话仓库。 */
  readonly server: Server;
  /** 停止监听、断开连接并停止扫码；撤销已确认但未领取的登录，不再写会话仓库。可以重复调用。 */
  close(): Promise<void>;
}

/** 启动一个实例，端口绑定成功才返回；绑不上就抛错。 */
export declare const startQQMusicApi: (options?: QQMusicApiOptions) => Promise<QQMusicApiInstance>;
