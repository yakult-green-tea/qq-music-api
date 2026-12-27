'use strict';

const extra = {
  '/getSongInfo': ['/getSongInfo/fixture-song-a/90001'],
  '/getSongListDetail': ['/getSongListDetail/70001'],
};

const serverlessExtraPaths = (path) => extra[path] ?? [];
module.exports = { serverlessExtraPaths };
