import path from 'node:path';
import Koa from 'koa';
import Router from 'koa-router';
import request from 'supertest';

const baseline = process.env.QQ_TEST_BASELINE === '1';
const root = baseline ? path.resolve('.compat/3.3.9/package/dist/src') : path.resolve('src');
const auth = require(path.join(root, 'services/auth/qrLogin'));
const operations = (name: string) => require(path.join(root, 'routes/operations', name));
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

it.each([
  'qr',
  'connecting',
  'connack',
  'subscribing',
] as const)('取消时机 %s 保持旧版 HTTP 回应', async (stage) => {
  const qr = deferred<void>();
  const qrStarted = deferred<void>();
  const connected = deferred<any>();
  const connectStarted = deferred<void>();
  const connectSent = deferred<void>();
  const subscribed = deferred<void>();
  let handlers: any;
  let listener: any;
  let closeCount = 0;
  const sent: number[] = [];
  const socket = {
    send(bytes: Uint8Array) {
      sent.push(bytes[0]);
      if (bytes[0] === 0x10) {
        connectSent.resolve();
        if (stage !== 'connack')
          queueMicrotask(() => handlers.message(Buffer.from([0x20, 3, 0, 0, 0])));
      }
      if (bytes[0] === 0x82) {
        subscribed.resolve();
        if (stage !== 'subscribing')
          queueMicrotask(() => handlers.message(Buffer.from([0x90, 4, 0, 1, 0, 0])));
      }
    },
    close() {
      closeCount += 1;
      handlers?.close();
    },
  };
  const listen = auth.createMqttListenOver((_url: string, _protocol: string, callbacks: any) => {
    handlers = callbacks;
    connectStarted.resolve();
    return connected.promise;
  });
  const driver = {
    mode: 'push',
    createQr: async () => {
      qrStarted.resolve();
      if (stage === 'qr') await qr.promise;
      return { identifier: 'fixture-id', imageUrl: 'fixture-image' };
    },
    start: (_session: unknown, context: any) => {
      listener = listen('fixture-id', context.onEvent, context.timeoutMs);
      return listener;
    },
    advance: async () => [],
    close: () => listener?.close(),
  };
  const service = auth.createQrLoginService({
    qrSessionRepository: auth.createMemoryQrSessionRepository([
      {
        key: 'fixture-key',
        channel: 'qq',
        state: 'created',
        createdAt: Date.now(),
        expiresAt: Date.now() + 180000,
      },
    ]),
    drivers: { qq: driver },
  });
  if (baseline) require(path.join(root, 'services/auth/qrLogin.node')).default = service;
  const controller = require(path.join(root, 'controllers/operation')).operationController;
  const host = new Koa();
  host.context.qqLoginService = service;
  const router = new Router();
  router.get('/login/qr/create', controller(operations('qrCreate').qrCreate));
  router.get('/login/qr/cancel', controller(operations('qrCancel').qrCancel));
  host.use(router.routes());
  const creating = request(host.callback())
    .get('/login/qr/create?key=fixture-key')
    .then((result) => result);
  if (stage === 'qr') await qrStarted.promise;
  if (stage !== 'qr') await connectStarted.promise;
  if (stage === 'subscribing') {
    connected.resolve(socket);
    await subscribed.promise;
  }
  if (stage === 'connack') {
    connected.resolve(socket);
    await connectSent.promise;
  }
  const canceled = await request(host.callback()).get('/login/qr/cancel?key=fixture-key');
  if (stage === 'qr') qr.resolve();
  if (stage === 'connack') handlers.message(Buffer.from([0x20, 3, 0, 0, 0]));
  if (stage !== 'subscribing') connected.resolve(socket);
  const result = await creating;
  expect(canceled.status).toBe(200);
  expect(canceled.body).toEqual({ code: 200 });
  expect(result.status).toBe(stage === 'subscribing' ? 502 : 200);
  if (stage !== 'subscribing')
    expect(result.body).toEqual({ code: 200, data: { qrimg: 'fixture-image' } });
  else expect(result.body).toEqual({ code: 502, message: 'Unable to create QR login' });
  if (!baseline && stage === 'qr') expect(listener).toBeUndefined();
  if (!baseline && stage === 'connecting') {
    expect(sent).toEqual([]);
    expect(closeCount).toBeGreaterThan(0);
  }
  if (!baseline && stage === 'connack') {
    expect(sent).toEqual([0x10]);
    expect(closeCount).toBeGreaterThan(0);
  }
  listener?.close();
}, 15000);

(baseline ? it.skip : it)('关闭后忽略迟到的 MQTT 转址，不再重连', async () => {
  const sent = deferred<void>();
  let handlers: any;
  const connect = jest.fn(async (_url: string, _protocol: string, callbacks: any) => {
    handlers = callbacks;
    return {
      send: () => sent.resolve(),
      close: () => callbacks.close(),
    };
  });
  const listen = auth.createMqttListenOver(connect);
  const listener = listen('fixture-id', () => undefined, 1000);
  const ready = listener.ready.catch(() => undefined);
  await sent.promise;
  listener.close();
  handlers.message(Buffer.from([0x20, 7, 0, 0x9c, 4, 0x1c, 0, 1, 120]));
  await ready;
  await listener.done.catch(() => undefined);
  expect(connect).toHaveBeenCalledTimes(1);
});
