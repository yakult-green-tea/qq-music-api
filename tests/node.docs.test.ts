import { readFileSync } from 'node:fs';
import path from 'node:path';

it('嵌入入口示例与多实例注意事项完整', () => {
  const doc = readFileSync(path.resolve('docs/README.md'), 'utf8');
  const section = doc.split('### 嵌入 Node 或 Electron')[1].split('### 开发命令')[0];
  const example = section.match(/```js([\s\S]*?)```/)?.[1] ?? '';
  expect(example).toContain('onLoginFailure: ({ kind, stage })');
  expect(example).not.toContain('error.message');
  expect(section).toContain('只能检查同一个仓库对象');
  expect(section).toContain('不能共用同一个会话文件');
  expect(section).toContain('默认设备文件');
  expect(section).toContain('Cookie 不区分端口');
  expect(section).toContain('自行携带 token');
  expect(section).toContain('已确认但尚未领取的登录会撤销');
});
