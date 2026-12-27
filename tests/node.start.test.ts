import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
// `./node` 是给嵌入方的正式入口：加载不监听，每次启动互不相干，关掉能再开。
// 这里走真的 Koa 应用和本机端口，不连上游；`offlineNetwork` 之外的地址只有 127.0.0.1。
import { type QQMusicApiAuthEvent, startQQMusicApi } from '../src/node';
import deviceFixture from './fixtures/contracts/device-v1.json';

const get = (port: number, path: string, init?: RequestInit) =>
  fetch(`http://127.0.0.1:${port}${path}`, init);
const record = (token: string) => ({
  token: token.repeat(64),
  credential: { musicid: '10000', musickey: 'fixture-key', loginType: 2 },
  device: deviceFixture.device,
  expiresAt: Date.now() + 3_600_000,
});
const repositoryOf = (sessions: unknown[] = []) => {
  const save = jest.fn();
  return { kind: 'fixture', load: jest.fn(() => sessions), save };
};
const start = (options: Parameters<typeof startQQMusicApi>[0] = {}) =>
  startQQMusicApi({ deviceStatePath: null, ...options });

describe('startQQMusicApi', () => {
  it('两个并发启动不能共用同一个会话仓库，关闭后可以再用', async () => {
    const repository = repositoryOf();
    const [first, second] = await Promise.allSettled([
      start({ sessionRepository: repository }),
      start({ sessionRepository: repository }),
    ]);
    expect(first.status).toBe('fulfilled');
    expect(second.status).toBe('rejected');
    if (first.status !== 'fulfilled' || second.status !== 'rejected') throw new Error('fixture');
    expect(second.reason.message).toBe('会话仓库正在被其他实例使用');
    await first.value.close();
    const reopened = await start({ sessionRepository: repository });
    await reopened.close();
  });

  it('启动失败后释放会话仓库', async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const { port } = blocker.address() as AddressInfo;
    const repository = repositoryOf();
    try {
      await expect(start({ port, sessionRepository: repository })).rejects.toMatchObject({
        code: 'EADDRINUSE',
      });
      const api = await start({ sessionRepository: repository });
      await api.close();
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }
  });
  it('默认只听本机的空闲端口，回报实际端口', async () => {
    const api = await start();
    try {
      const address = api.server.address() as AddressInfo;
      expect(address.address).toBe('127.0.0.1');
      expect(api.port).toBe(address.port);
      expect((await get(api.port, '/login/channels')).status).toBe(200);
    } finally {
      await api.close();
    }
  });

  it('两个实例各用各的会话，关掉一个不影响另一个', async () => {
    const [a, b] = [repositoryOf([record('a')]), repositoryOf([record('b')])];
    const [one, two] = await Promise.all([
      start({ sessionRepository: a }),
      start({ sessionRepository: b }),
    ]);
    try {
      expect(one.port).not.toBe(two.port);
      expect([a.load, b.load].map((load) => load.mock.calls.length)).toEqual([1, 1]);
      await get(one.port, '/logout', { headers: { 'X-QQ-Session': 'a'.repeat(64) } });
      expect(a.save).toHaveBeenLastCalledWith([]);
      expect(b.save).not.toHaveBeenCalled();
      await one.close();
      await expect(get(one.port, '/login/channels')).rejects.toThrow();
      expect((await get(two.port, '/login/channels')).status).toBe(200);
    } finally {
      await Promise.all([one.close(), two.close()]);
    }
  });

  it('关掉之后同一个端口能再开；重复关闭没有副作用', async () => {
    const first = await start();
    await Promise.all([first.close(), first.close()]);
    const second = await start({ port: first.port });
    expect(second.port).toBe(first.port);
    await second.close();
  });

  it('关闭时断开还开着的连接，不会一直等', async () => {
    const api = await start();
    const response = await get(api.port, '/login/channels', {
      headers: { connection: 'keep-alive' },
    });
    await response.text();
    await api.close();
    expect(api.server.listening).toBe(false);
  });

  it('端口被占用时抛错，之后换端口照样能启动', async () => {
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const { port } = blocker.address() as AddressInfo;
    await expect(start({ port })).rejects.toMatchObject({ code: 'EADDRINUSE' });
    await new Promise((resolve) => blocker.close(resolve));
    const api = await start({ port });
    expect(api.port).toBe(port);
    await api.close();
  });

  it('监听之后 server 再出错，不会变成宿主的未处理异常', async () => {
    const api = await start();
    expect(() => api.server.emit('error', new Error('fixture'))).not.toThrow();
    await api.close();
  });

  it('未验证的写入默认关闭，不受环境变量影响；选项打开才放行', async () => {
    const previous = process.env.QQ_UNVERIFIED_WRITES_ENABLED;
    process.env.QQ_UNVERIFIED_WRITES_ENABLED = '1';
    const [closed, open] = await Promise.all([start(), start({ unverifiedWritesEnabled: true })]);
    try {
      const post = (port: number) =>
        get(port, '/user/blacklist/remove', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{}',
        });
      expect((await post(closed.port)).status).toBe(501);
      expect((await post(open.port)).status).toBe(401);
    } finally {
      if (previous === undefined) delete process.env.QQ_UNVERIFIED_WRITES_ENABLED;
      else process.env.QQ_UNVERIFIED_WRITES_ENABLED = previous;
      await Promise.all([closed.close(), open.close()]);
    }
  });

  it('登录事件从启动时读会话就开始交给宿主，关闭后停止', async () => {
    const events: QQMusicApiAuthEvent[] = [];
    const failing = {
      ...repositoryOf(),
      load: () => {
        throw new Error('fixture-private');
      },
    };
    const api = await start({
      sessionRepository: failing,
      onAuthEvent: (event) => events.push(event),
    });
    expect(events.map(({ event }) => event)).toContain('qq-auth.auth-session.load-failed');
    expect(events.every(({ event }) => event.startsWith('qq-auth.'))).toBe(true);
    expect(JSON.stringify(events)).not.toContain('fixture-private');
    await api.close();
    const count = events.length;
    const other = await start();
    await other.close();
    expect(events).toHaveLength(count);
  });
});
