import { createQrLoginService } from '../src/services/auth/qrLogin';
import { createStoredSessionResolver } from '../src/services/auth/sessionState';
import deviceFixture from './fixtures/contracts/device-v1.json';

const now = 1800000000000;
const credential = {
  musicid: '1',
  musickey: 'fixture-key',
  loginType: 2,
  refresh_key: 'fixture-refresh',
  musickeyCreateTime: now / 1000 - 100,
  keyExpiresIn: 200,
};
const session = {
  token: 'a'.repeat(64),
  credential,
  device: deviceFixture.device,
  expiresAt: now + 3600000,
};

it('关闭后晚到的续期与登出不能写回旧仓库', async () => {
  let release!: (value: typeof credential) => void;
  const pending = new Promise<typeof credential>((resolve) => {
    release = resolve;
  });
  let saved: any[] = [session];
  const save = jest.fn((sessions: readonly any[]) => {
    saved = [...sessions];
  });
  const repository = { kind: 'fixture', load: () => saved, save };
  const refresh = jest.fn(() => pending);
  const resolver = createStoredSessionResolver({
    repository,
    now: () => now,
    randomBytes: (size) => Buffer.alloc(size, 3),
    refreshCredential: refresh,
  });
  const service = createQrLoginService({ sessionResolver: resolver, now: () => now });
  const refreshing = resolver.resolve(session.token);
  expect(refresh).toHaveBeenCalledTimes(1);
  service.closeQrSessions();
  const reopened = createStoredSessionResolver({
    repository,
    now: () => now,
    randomBytes: (size) => Buffer.alloc(size, 4),
  });
  await reopened.issue({ credential, device: deviceFixture.device, expiresAt: now + 3600000 });
  const writesAtClose = save.mock.calls.length;
  const reopenedState = saved;
  release({ ...credential, musickey: 'new-fixture-key' });
  await refreshing;
  await resolver.revoke(session.token);
  expect(save).toHaveBeenCalledTimes(writesAtClose);
  expect(saved).toEqual(reopenedState);
});

it('关闭时撤销正在交付但尚未确认的 token', async () => {
  let saved: any[] = [];
  const save = jest.fn((sessions: readonly any[]) => {
    saved = [...sessions];
  });
  const resolver = createStoredSessionResolver({
    repository: { kind: 'fixture', load: () => [], save },
    now: () => now,
    randomBytes: (size) => Buffer.alloc(size, 3),
  });
  const service = createQrLoginService({ sessionResolver: resolver, now: () => now });
  const issue = resolver.issue({
    credential,
    device: deviceFixture.device,
    expiresAt: now + 3600000,
  });
  service.closeQrSessions();
  await issue;
  expect(saved).toEqual([]);
});

it.each(['先写入', '后写入'])('保存时同步关闭：%s 也不会留下 token', async (order) => {
  let saved: any[] = [];
  let triggered = false;
  const repository = {
    kind: 'fixture',
    load: () => [],
    save: (sessions: readonly any[]) => {
      if (!triggered && sessions.length) {
        triggered = true;
        if (order === '先写入') saved = [...sessions];
        resolver.close?.();
        if (order === '后写入') saved = [...sessions];
      } else saved = [...sessions];
    },
  };
  const resolver = createStoredSessionResolver({
    repository,
    now: () => now,
    randomBytes: (size) => Buffer.alloc(size, 3),
  });
  await resolver.issue({ credential, device: deviceFixture.device, expiresAt: now + 3600000 });
  expect(saved).toEqual([]);
});
