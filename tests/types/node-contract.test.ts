import type * as Source from '../../src/node';
import type * as Published from '../../types/node';
import { assertType, type IsEqual } from './assert-type';

// `./node` 对外的类型是手写的 types/node.d.ts。这里和源码逐项比，`npm run build` 会编译这个文件，对不上就失败。
assertType<IsEqual<keyof typeof Source, keyof typeof Published>>();
assertType<IsEqual<keyof Source.StartQQMusicApiOptions, keyof Published.StartQQMusicApiOptions>>();
assertType<IsEqual<Source.QQMusicApiInstance, Published.QQMusicApiInstance>>();
assertType<IsEqual<Source.AuthEvent, Published.AuthEvent>>();
// 照手写类型写的调用，源码收得下；源码交出来的，也符合手写的样子。
assertType<Published.StartQQMusicApiOptions extends Source.StartQQMusicApiOptions ? true : false>();
assertType<
  Parameters<
    NonNullable<Source.StartQQMusicApiOptions['onLoginFailure']>
  >[0] extends Published.LoginFailureReport
    ? true
    : false
>();
assertType<typeof Source.startQQMusicApi extends typeof Published.startQQMusicApi ? true : false>();

describe('`./node` 的手写类型', () => {
  it('和源码的类型一致（编译时检查）', () => {
    expect(true).toBe(true);
  });
});
