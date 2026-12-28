import request from 'supertest';
import { startQQMusicApi } from '../src/node';
import { configureAuthSessionRepository, qrLoginService } from '../src/services/auth/qrLogin.node';
import deviceFixture from './fixtures/contracts/device-v1.json';

const repository = () => ({ kind: 'fixture', load: () => [], save: jest.fn() });
const start = (sessionRepository: ReturnType<typeof repository>) =>
  startQQMusicApi({ deviceStatePath: null, sessionRepository });

test('两个入口不能共用仓库，切换后旧仓库可以再用', async () => {
  const first = repository();
  const second = repository();
  configureAuthSessionRepository(first);
  configureAuthSessionRepository(first);
  await expect(start(first)).rejects.toThrow('会话仓库正在被其他实例使用');
  const api = await start(second);
  expect(() => configureAuthSessionRepository(second)).toThrow('会话仓库正在被其他实例使用');
  await expect(start(first)).rejects.toThrow('会话仓库正在被其他实例使用');
  await api.close();
  configureAuthSessionRepository(second);
  const reopened = await start(first);
  await reopened.close();
});

test('直接关闭服务器后释放仓库，再调用 close 也能结束', async () => {
  const repo = repository();
  const api = await start(repo);
  await new Promise<void>((resolve, reject) =>
    api.server.close((error) => (error ? reject(error) : resolve())),
  );
  const reopened = await start(repo);
  await api.close();
  await reopened.close();
});

test('根入口重复设定同一个仓库会重新读取，仓库仍被占用', async () => {
  let stored: any[] = [];
  const repo = {
    kind: 'fixture',
    load: () => stored,
    save: (sessions: readonly any[]) => {
      stored = [...sessions];
    },
  };
  configureAuthSessionRepository(repo);
  const token = 'b'.repeat(64);
  stored = [
    {
      token,
      credential: { musicid: '1', musickey: 'fixture-key', loginType: 2 },
      device: deviceFixture.device,
      expiresAt: Date.now() + 3600000,
    },
  ];
  configureAuthSessionRepository(repo);
  await qrLoginService.logout(token);
  expect(stored).toEqual([]);
  await expect(start(repo as any)).rejects.toThrow('会话仓库正在被其他实例使用');
});

test('切换仓库时读取抛错，占用记录跟着实际使用的仓库', async () => {
  const previous = repository();
  const broken = repository();
  broken.load = () =>
    [
      {
        get token() {
          throw new Error('fixture load');
        },
      },
    ] as any;
  configureAuthSessionRepository(previous);
  expect(() => configureAuthSessionRepository(broken)).toThrow('fixture load');
  broken.load = () => [];
  await expect(start(broken)).rejects.toThrow('会话仓库正在被其他实例使用');
  const api = await start(previous);
  await api.close();
});

test('读取仓库时又设定另一个仓库，只占用最后那个', async () => {
  const outer = repository();
  const inner = repository();
  outer.load = () => {
    outer.load = () => [];
    configureAuthSessionRepository(inner);
    return [];
  };
  configureAuthSessionRepository(outer);
  await expect(start(inner)).rejects.toThrow('会话仓库正在被其他实例使用');
  const first = await start(outer);
  await first.close();
  configureAuthSessionRepository(repository());
  const second = await start(inner);
  await second.close();
});

test('保存途中关闭，仓库等服务器关完才释放', async () => {
  const token = 'c'.repeat(64);
  let stored: any[] = [
    {
      token,
      credential: { musicid: '1', musickey: 'fixture-key', loginType: 2 },
      device: deviceFixture.device,
      expiresAt: Date.now() + 3600000,
    },
  ];
  let closing: Promise<void> | undefined;
  let reopening: Promise<unknown> | undefined;
  const repo = {
    kind: 'fixture',
    load: () => stored,
    save: (sessions: readonly any[]) => {
      stored = [...sessions];
      if (closing) return;
      closing = api.close();
      reopening = start(repo as any).catch((error) => error.message);
    },
  };
  const api = await start(repo as any);
  // 关闭会断开这个请求，只看仓库的结果。
  await request(api.server)
    .get('/logout')
    .set('X-QQ-Session', token)
    .catch(() => undefined);
  await closing;
  expect(await reopening).toBe('会话仓库正在被其他实例使用');
  const reopened = await start(repo as any);
  await reopened.close();
});
