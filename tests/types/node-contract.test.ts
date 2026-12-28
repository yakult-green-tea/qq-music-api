import type * as Source from '../../src/node';
import type * as Published from '../../types/node';
import { assertType, type IsEqual } from './assert-type';

// `./node` 对外的类型是手写的 types/node.d.ts。这里和源码逐项比，`npm run build` 会编译这个文件，对不上就失败。
assertType<IsEqual<keyof typeof Source, keyof typeof Published>>();
assertType<IsEqual<keyof Source.QQMusicApiOptions, keyof Published.QQMusicApiOptions>>();
assertType<IsEqual<Source.QQMusicApiInstance, Published.QQMusicApiInstance>>();
assertType<IsEqual<Source.QQMusicApiAuthEvent, Published.QQMusicApiAuthEvent>>();
// 照手写类型写的调用，源码收得下；源码交出来的，也符合手写的样子。
assertType<Published.QQMusicApiOptions extends Source.QQMusicApiOptions ? true : false>();
assertType<
  Parameters<
    NonNullable<Source.QQMusicApiOptions['onLoginFailure']>
  >[0] extends Published.QQMusicApiLoginFailure
    ? true
    : false
>();
assertType<typeof Source.startQQMusicApi extends typeof Published.startQQMusicApi ? true : false>();

describe('`./node` 的手写类型', () => {
  it('和源码的类型一致（编译时检查）', () => {
    expect(true).toBe(true);
  });
});

// 旧名称尚未发布，不应成为公开类型。
// @ts-expect-error
type RemovedOptions = Published.StartQQMusicApiOptions;
// @ts-expect-error
type RemovedEvent = Published.AuthEvent;
// @ts-expect-error
type RemovedFailure = Published.LoginFailureReport;
// @ts-expect-error
type RemovedSourceOptions = Source.StartQQMusicApiOptions;
// @ts-expect-error
type RemovedSourceEvent = Source.AuthEvent;
