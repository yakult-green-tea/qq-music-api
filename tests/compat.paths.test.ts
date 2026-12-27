import { resolve } from 'node:path';

const { serverlessExtraPaths } = require(resolve('scripts/compat/paths'));
const approvalOf = require('../scripts/compat/approval');
const approved = require('../scripts/compat/approved.json');

it('Serverless 覆盖两个带参数的旧路径', () => {
  expect(serverlessExtraPaths('/getSongInfo')).toEqual(['/getSongInfo/fixture-song-a/90001']);
  expect(serverlessExtraPaths('/getSongListDetail')).toEqual(['/getSongListDetail/70001']);
  expect(serverlessExtraPaths('/getAlbumInfo')).toEqual([]);
});

it.each([
  '/getSongInfo/fixture-song-a/90001',
  '/getSongListDetail/70001',
])('%s 只核准 Serverless 的上游 HTTP 500', (path) => {
  const testCase = { path, method: 'GET', runtime: 'serverless', scenario: 'http500' };
  const before = { status: 200, headers: {}, upstream: [{ url: 'fixture' }] };
  const after = {
    status: 500,
    headers: {},
    upstream: before.upstream,
    body: { error: 'Upstream request failed (HTTP 500)' },
  };
  const check = (entry: object, result = after) =>
    approvalOf(entry, before, result, approved, '3.3.9');
  expect(check(testCase)).toBeDefined();
  expect(check({ ...testCase, scenario: 'business' })).toBeUndefined();
  expect(check({ ...testCase, runtime: 'node' })).toBeUndefined();
  expect(check(testCase, { ...after, headers: { extra: 'value' } })).toBeUndefined();
});
