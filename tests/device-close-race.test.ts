import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as bootstrap from '../src/services/auth/bootstrap';
import { createFileDeviceContextRepository } from '../src/services/auth/deviceContext';
import { createQrLoginService } from '../src/services/auth/qrLogin';

it('关闭时等待的设备请求不能覆盖新实例写入的文件', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-device-test-'));
  const file = path.join(dir, 'device.json');
  let release!: () => void;
  let started!: () => void;
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const mock = jest.spyOn(bootstrap, 'ensureQimei').mockImplementation(async (_http, device) => {
    calls += 1;
    if (calls === 1) {
      started();
      await pending;
      device.qimei16 = 'old-fixture';
    } else device.qimei16 = 'new-fixture';
    return true;
  });
  const refresh = jest.spyOn(bootstrap, 'refreshAndroidSession').mockResolvedValue(undefined);
  try {
    const repo = createFileDeviceContextRepository(file);
    const old = createQrLoginService({ deviceRepository: repo });
    const request = old.createSession();
    const result = request.catch((error) => error);
    await entered;
    old.closeQrSessions();
    const fresh = createQrLoginService({
      deviceRepository: createFileDeviceContextRepository(file),
    });
    await fresh.createSession();
    fresh.closeQrSessions();
    release();
    expect((await result).httpStatus).toBe(503);
    expect(repo.load()?.qimei16).toBe('new-fixture');
  } finally {
    mock.mockRestore();
    refresh.mockRestore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
