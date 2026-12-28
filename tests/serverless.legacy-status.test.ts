import { handleRequest } from '../src/serverless';

// QQ 的非 2xx 不能当成「没有资料」：和 Node 一样回 500，并留下上游状态。
const ROUTES = [
  '/getLyric?songmid=fixture',
  '/getAlbumInfo?albummid=fixture',
  '/getSingerHotsong?singermid=fixture',
  '/getSingerAlbum?singermid=fixture',
  '/getSongListDetail/1',
  '/getSongInfo/fixture',
];

describe('serverless legacy upstream status', () => {
  afterEach(() => jest.restoreAllMocks());
  describe.each([429, 500, 503])('HTTP %s', (status) => {
    it.each(ROUTES)('%s reports a failure', async (path) => {
      jest
        .spyOn(global, 'fetch')
        .mockImplementation(async () => new Response('fixture-private', { status }));
      const response = await handleRequest(new Request(`https://api.test${path}`), {});
      const text = await response.text();
      expect(response.status).toBe(500);
      expect(text).toContain(String(status));
      expect(text).not.toContain('fixture-private');
    });
  });
});
