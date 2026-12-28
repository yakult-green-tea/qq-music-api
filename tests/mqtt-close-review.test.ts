import {
  createMqttListenOver,
  type MqttSocket,
  type MqttSocketHandlers,
} from '../src/services/auth/mqtt';

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const fixture = () => {
  let handlers!: MqttSocketHandlers;
  let resolve!: (socket: MqttSocket) => void;
  let reject!: (error: Error) => void;
  const sent: number[] = [];
  const socket = { send: (data: Uint8Array) => sent.push(data[0]), close: () => handlers.close() };
  const listener = createMqttListenOver((_url, _protocol, h) => {
    handlers = h;
    return new Promise<MqttSocket>((yes, no) => {
      resolve = yes;
      reject = no;
    });
  })('fixture', () => undefined, 5000);
  void listener.ready.catch(() => undefined);
  void listener.done.catch(() => undefined);
  return {
    listener,
    sent,
    resolve: () => resolve(socket),
    reject,
    get handlers() {
      return handlers;
    },
  };
};
const connack = Uint8Array.from([0x20, 3, 0, 0, 0]);
const suback = Uint8Array.from([0x90, 4, 0, 1, 0, 0]);

test('连接中关闭后连上，两个 promise 都失败', async () => {
  const f = fixture();
  f.listener.close();
  f.resolve();
  await expect(f.listener.ready).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  await expect(f.listener.done).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  expect(f.sent).toEqual([]);
});

test('连接中关闭后握手失败，保留原错误', async () => {
  const f = fixture();
  f.listener.close();
  f.reject(new Error('fixture handshake'));
  await expect(f.listener.ready).rejects.toThrow('fixture handshake');
  await expect(f.listener.done).rejects.toThrow('fixture handshake');
  expect(f.sent).toEqual([]);
});

test('等待 CONNACK 时关闭，两个 promise 都失败', async () => {
  const f = fixture();
  f.resolve();
  await tick();
  f.listener.close();
  await expect(f.listener.ready).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  await expect(f.listener.done).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  expect(f.sent).toEqual([0x10]);
});

test('收到 CONNACK 后立刻关闭，不发送订阅', async () => {
  const f = fixture();
  f.resolve();
  await tick();
  f.handlers.message(connack);
  f.listener.close();
  await expect(f.listener.ready).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  await expect(f.listener.done).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  expect(f.sent).toEqual([0x10]);
});

test('等待 SUBACK 时关闭仍是原有连接错误', async () => {
  const f = fixture();
  f.resolve();
  await tick();
  f.handlers.message(connack);
  await tick();
  f.listener.close();
  await expect(f.listener.ready).rejects.toThrow('MQTT WebSocket closed');
  await expect(f.listener.done).rejects.toThrow('MQTT WebSocket closed');
  expect(f.sent).toEqual([0x10, 0x82]);
});

test('正常收到 SUBACK 才 ready', async () => {
  const f = fixture();
  f.resolve();
  await tick();
  f.handlers.message(connack);
  await tick();
  let ready = false;
  void f.listener.ready.then(() => {
    ready = true;
  });
  await tick();
  expect(ready).toBe(false);
  f.handlers.message(suback);
  await f.listener.ready;
  expect(f.sent).toEqual([0x10, 0x82]);
  f.listener.close();
  await expect(f.listener.done).rejects.toThrow();
});

test('CONNACK 返回后、订阅前关闭，不发送订阅', async () => {
  const f = fixture();
  f.resolve();
  await tick();
  f.handlers.message(connack);
  queueMicrotask(() => f.listener.close());
  await expect(f.listener.ready).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  await expect(f.listener.done).rejects.toMatchObject({ name: 'MqttListenerClosedError' });
  expect(f.sent).toEqual([0x10]);
});

test.each([
  ['网络错误', 'MQTT WebSocket error'],
  ['对方断开', 'MQTT WebSocket closed'],
])('等待 CONNACK 时先发生%s，随后取消不会盖掉原因', async (kind, message) => {
  const f = fixture();
  f.resolve();
  await tick();
  if (kind === '网络错误') f.handlers.error(new Error('fixture'));
  else f.handlers.close();
  f.listener.close();
  await expect(f.listener.ready).rejects.toThrow(message);
  await expect(f.listener.done).rejects.toThrow(message);
  expect(f.sent).toEqual([0x10]);
});
