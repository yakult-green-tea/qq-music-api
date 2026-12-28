import { createMemoryDeviceContextRepository } from '../src/services/auth/deviceContext';
import type { AuthHttpClient } from '../src/services/auth/httpClient';
import {
  createMemoryAuthSessionRepository,
  createQrLoginService,
  type LoginFailureReport,
  type QrChannelDriver,
  type QrEvent,
} from '../src/services/auth/qrLogin';
import { addLogSink, logger } from '../src/util/logger';
import deviceFixture from './fixtures/contracts/device-v1.json';

// 嵌入方用来做诊断的两个口子（登录失败的原始错误、旁听日志），以及关闭实例时收掉扫码。
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 5));
const success = (data: unknown) =>
  ({ data: { code: 0, req_0: { code: 0, data } }, status: 200 }) as never;

const setup = (
  onLoginFailure: ((failure: LoginFailureReport) => void) | undefined,
  fail?: { bootstrap?: Error; createQr?: Error },
) => {
  let release: () => void = () => undefined;
  const loginGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const close = jest.fn();
  let emit: (event: QrEvent) => void = () => undefined;
  const http = {
    getCookieHeader: () => '',
    request: jest.fn(),
    post: jest.fn(async (_url: string, sent: unknown) => {
      const { req_0: rpc } = (typeof sent === 'string' ? JSON.parse(sent) : sent) as {
        req_0?: { method: string };
      };
      if (fail?.bootstrap) throw fail.bootstrap;
      if (!rpc)
        return {
          data: {
            data: JSON.stringify({ code: 0, data: { q16: 'q'.repeat(36), q36: 'r'.repeat(36) } }),
          },
          status: 200,
        } as never;
      if (rpc.method === 'GetSession') return success({ session: { uid: 1, sid: 'sid' } });
      if (rpc.method === 'Login') {
        await loginGate;
        return success({ musicid: 10000, musickey: 'k'.repeat(40), loginType: 2 });
      }
      return success({ info: { nick: 'fixture-nick' } });
    }),
  } as unknown as AuthHttpClient;
  const driver: QrChannelDriver = {
    mode: 'push',
    createQr: async () => {
      if (fail?.createQr) throw fail.createQr;
      return { identifier: 'fixture-qr', imageUrl: 'data:image/png;base64,' };
    },
    start: (_session, options) => {
      emit = options.onEvent;
      return { ready: Promise.resolve(), done: new Promise<void>(() => undefined), close };
    },
    advance: async () => [],
    close: () => undefined,
  };
  const repository = createMemoryAuthSessionRepository();
  const service = createQrLoginService({
    http,
    deviceRepository: createMemoryDeviceContextRepository(deviceFixture.device),
    authSessionRepository: repository,
    drivers: { qq: driver },
    onLoginFailure,
  });
  const confirm = () =>
    emit({
      type: 'cookies',
      payload: { cookies: { qqmusic_uin: { value: '10000' }, qqmusic_key: { value: 'ticket' } } },
    } as QrEvent);
  const stored = () => (repository.load() as unknown[] | null) ?? [];
  return { service, confirm, release, close, stored };
};

describe('登录失败回调', () => {
  it('二维码建出来之前失败：交出原始错误和阶段，对外的回应不变', async () => {
    const cause = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    const seen: LoginFailureReport[] = [];
    const watched = setup((failure) => seen.push(failure), { bootstrap: cause });
    const plain = setup(undefined, { bootstrap: cause });
    const [a, b] = await Promise.all(
      [watched, plain].map(({ service }) => service.createSession('qq').catch((e: Error) => e)),
    );
    expect(a).toEqual(b);
    expect((a as Error).message).toBe('Unable to start QR login');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: 'bootstrap', stage: expect.any(String) });
    expect(seen[0].error).toBe(cause);
    expect(JSON.stringify(a)).not.toContain('ENOTFOUND');
  });

  it('某一次扫码失败：另带通道和失败前的状态，同一次只报一回', async () => {
    const cause = new Error('fixture create failure');
    const seen: LoginFailureReport[] = [];
    const { service } = setup((failure) => seen.push(failure), { createQr: cause });
    const key = await service.createSession('qq');
    await expect(service.createQr(key)).rejects.toThrow('Unable to create QR login');
    expect(seen).toEqual([
      { kind: 'session', stage: 'qr-create', channel: 'qq', state: 'creating', error: cause },
    ]);
  });

  it('回调自己抛错不影响登录流程', async () => {
    const { service } = setup(
      () => {
        throw new Error('host bug');
      },
      { createQr: new Error('fixture') },
    );
    const key = await service.createSession('qq');
    await expect(service.createQr(key)).rejects.toThrow('Unable to create QR login');
    expect(await service.checkQr(key)).toMatchObject({ code: 800, failureStage: 'qr-create' });
  });
});

describe('旁听日志', () => {
  it('不受日志级别影响，取消后不再收到，抛错不影响写日志的一方', () => {
    const seen: unknown[][] = [];
    const removeBroken = addLogSink(() => {
      throw new Error('host bug');
    });
    const remove = addLogSink((level, args) => seen.push([level, ...args]));
    try {
      expect(() => logger.info('qq-auth.fixture', { a: 1 })).not.toThrow();
      expect(seen).toEqual([['info', 'qq-auth.fixture', { a: 1 }]]);
    } finally {
      remove();
      removeBroken();
    }
    logger.info('qq-auth.fixture');
    expect(seen).toHaveLength(1);
  });
});

describe('关闭实例时收掉扫码', () => {
  it('关闭后拒绝新扫码且不报告失败', async () => {
    const failure = jest.fn();
    const { service } = setup(failure);
    service.closeQrSessions();
    await expect(service.createSession('qq')).rejects.toThrow();
    expect(failure).not.toHaveBeenCalled();
  });

  it('创建会话途中关闭，不留下 key 或记作失败', async () => {
    const failure = jest.fn();
    const { service } = setup(failure);
    const http = (service as any).http as AuthHttpClient;
    const original = jest.mocked(http.post).getMockImplementation()!;
    let release!: () => void;
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    jest.spyOn(http, 'post').mockImplementation(async (...args) => {
      entered();
      await gate;
      return original(...args);
    });
    const creating = service.createSession('qq');
    await waiting;
    service.closeQrSessions();
    release();
    await expect(creating).rejects.toThrow();
    expect((service as any).qrSessionStore.values()).toEqual([]);
    expect(failure).not.toHaveBeenCalled();
  });

  it('确认但没有领取的登录在关闭时撤销', async () => {
    const { service, confirm, release, stored } = setup(undefined);
    await service.createQr(await service.createSession('qq'));
    release();
    confirm();
    await flush();
    expect(stored()).toHaveLength(1);
    service.closeQrSessions();
    await flush();
    expect(stored()).toEqual([]);
  });

  it('确认但没有领取时取消仍可领取', async () => {
    const { service, confirm, release, stored } = setup(undefined);
    const key = await service.createSession('qq');
    await service.createQr(key);
    release();
    confirm();
    await flush();
    service.cancelSession(key);
    expect(await service.checkQr(key)).toMatchObject({ code: 803 });
    expect(stored()).toHaveLength(1);
  });
  it('等待扫码的：断开监听，二维码失效', async () => {
    const { service, close } = setup(undefined);
    const key = await service.createSession('qq');
    await service.createQr(key);
    service.closeQrSessions();
    expect(close).toHaveBeenCalledTimes(1);
    expect(await service.checkQr(key)).toEqual({ code: 800, message: 'QR code expired' });
  });

  it('正在换凭证的：换到的会话撤销，不留没人拿得到的凭证', async () => {
    const { service, confirm, release, stored } = setup(undefined);
    await service.createQr(await service.createSession('qq'));
    confirm();
    await flush();
    service.closeQrSessions();
    release();
    await flush();
    expect(stored()).toEqual([]);
  });

  it('已经登录的：会话照旧有效', async () => {
    const { service, confirm, release, close, stored } = setup(undefined);
    const key = await service.createSession('qq');
    await service.createQr(key);
    release();
    confirm();
    await flush();
    expect(await service.checkQr(key)).toMatchObject({ code: 803 });
    service.closeQrSessions();
    expect(close).toHaveBeenCalled();
    expect(stored()).toHaveLength(1);
  });
});
