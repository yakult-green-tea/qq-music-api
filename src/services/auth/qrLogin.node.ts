import crypto from 'node:crypto';
import { playbackFallbackEnabledOf } from '../playback/playbackFallback';
import {
  createDefaultDeviceContextRepository,
  DEVICE_STATE_ENV,
  MEMORY_STATE_PATH,
} from './deviceContext';
import createAuthHttpClient from './httpClient';
import {
  type AuthSessionRepository,
  createMqttListen,
  createQrLoginService,
  type QrLoginDependencies,
  type QrLoginService,
  type WebSocketConstructor,
} from './qrLogin';
import { wechatPollBudgetMsOf } from './wechatLogin';

/**
 * The Node runtime wrapper: `qrLogin.ts` is runtime-neutral, and this file is the only place that
 * supplies the four Node-flavoured dependencies it used to default to internally.
 *
 * Why the split exists at all: dependency *injection* happens when the service is constructed, but
 * `require('ws')`, the axios client and the filesystem device repository were resolved when the
 * module was *imported*. A serverless bundle therefore carried `ws` and `axios` no matter what it
 * injected — measured, not assumed, with an esbuild metafile. Moving the four defaults here is
 * what takes them out of the neutral module's dependency closure.
 *
 * 🔴 The defaults below are exactly the expressions `qrLogin.ts` used to apply inline, so Node,
 * Electron and Docker behave identically and no caller has to register anything first. `randomBytes`
 * joined the other three when the neutral core's own default moved off `node:crypto` onto
 * `globalThis.crypto.getRandomValues` — a Vercel Edge Function refuses to deploy a bundle
 * importing `node:crypto` at all, and `qrLogin.ts` is shared by that bundle.
 */

// `ws` has no types of its own here and is only ever used through the structural
// `WebSocketConstructor` the protocol declares.
const WebSocketRuntime = require('ws') as WebSocketConstructor;

export interface NodeLoginServiceOptions {
  /** 设备标识文件的路径，`null` 只放内存；不给就照 `QQ_AUTH_STATE_PATH`。 */
  deviceStatePath?: string | null;
  sessionRepository?: AuthSessionRepository;
  onLoginFailure?: QrLoginDependencies['onLoginFailure'];
}

export const createNodeQrLoginService = (options: NodeLoginServiceOptions = {}): QrLoginService =>
  createQrLoginService({
    http: createAuthHttpClient(),
    playbackHintsEnabled: !['0', 'false'].includes(process.env.QQ_PLAYBACK_HINTS_ENABLED ?? ''),
    playbackFallbackEnabled: playbackFallbackEnabledOf(process.env.QQ_PLAYBACK_FALLBACK_ENABLED),
    createSessionHttp: createAuthHttpClient,
    deviceRepository: createDefaultDeviceContextRepository(
      options.deviceStatePath === undefined
        ? process.env
        : { [DEVICE_STATE_ENV]: options.deviceStatePath ?? MEMORY_STATE_PATH },
    ),
    authSessionRepository: options.sessionRepository,
    onLoginFailure: options.onLoginFailure,
    listen: createMqttListen(WebSocketRuntime),
    randomBytes: crypto.randomBytes,
    checkBudgetMs: wechatPollBudgetMsOf(process.env.QQ_WECHAT_POLL_BUDGET_MS),
  });

export const qrLoginService = createNodeQrLoginService();

/**
 * Runtime hook for embedding hosts. Folia calls this immediately after loading the npm package,
 * before the event loop can accept a request, so the singleton used by every controller sees the
 * restored encrypted sessions without exposing credentials through the HTTP surface.
 */
export const configureAuthSessionRepository = (repository: AuthSessionRepository): void => {
  qrLoginService.configureAuthSessionRepository(repository);
};

export default qrLoginService;
