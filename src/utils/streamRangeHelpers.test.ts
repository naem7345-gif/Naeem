import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseByteRangeHeader,
  shouldStreamHlsIncrementally,
  isSoundCloudPreviewTranscodingUrl,
  sumHlsPlaylistDurationSec,
  getBoundedRangeEndFromZero,
  sliceSegmentForByteLimit,
} from './streamRangeHelpers';

test('parseByteRangeHeader parses open, bounded, and suffix byte ranges', () => {
  assert.deepEqual(parseByteRangeHeader('bytes=0-'), {
    start: 0,
    end: null,
    isSuffix: false,
  });
  assert.deepEqual(parseByteRangeHeader('bytes=0-65535'), {
    start: 0,
    end: 65535,
    isSuffix: false,
  });
  assert.deepEqual(parseByteRangeHeader('bytes=1024-4095'), {
    start: 1024,
    end: 4095,
    isSuffix: false,
  });
  assert.deepEqual(parseByteRangeHeader('bytes=-512'), {
    start: 512,
    end: null,
    isSuffix: true,
  });
  assert.equal(parseByteRangeHeader(''), null);
  assert.equal(parseByteRangeHeader('bytes=500-100'), null);
  assert.equal(parseByteRangeHeader('items=0-5'), null);
});

test('shouldStreamHlsIncrementally always requires complete buffered delivery for accurate duration & seeking', () => {
  assert.equal(shouldStreamHlsIncrementally(undefined, 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally('', 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=0-', 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally(undefined, 'audio/mp4'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=0-', 'audio/mp4'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=0-65535', 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=131072-', 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=65536-131071', 'audio/mpeg'), false);
  assert.equal(shouldStreamHlsIncrementally('bytes=-1024', 'audio/mpeg'), false);
});

test('isSoundCloudPreviewTranscodingUrl detects preview-only SoundCloud transcodings', () => {
  assert.equal(
    isSoundCloudPreviewTranscodingUrl(
      'https://api-v2.soundcloud.com/media/soundcloud:tracks:123/abc/preview/hls'
    ),
    true
  );
  assert.equal(
    isSoundCloudPreviewTranscodingUrl(
      'https://api-v2.soundcloud.com/media/soundcloud:tracks:123/abc/preview/progressive'
    ),
    true
  );
  assert.equal(
    isSoundCloudPreviewTranscodingUrl(
      'https://api-v2.soundcloud.com/media/soundcloud:tracks:123/abc/stream/hls'
    ),
    false
  );
  assert.equal(isSoundCloudPreviewTranscodingUrl(null), false);
});

test('sumHlsPlaylistDurationSec accurately sums EXTINF durations to catch snipped 19s-30s playlists', () => {
  const snippedM3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:6',
    '#EXTINF:9.984,',
    'https://cf-hls-media.sndcdn.com/seg1.m4s',
    '#EXTINF:9.984,',
    'https://cf-hls-media.sndcdn.com/seg2.m4s',
    '#EXT-X-ENDLIST',
  ].join('\n');
  assert.ok(Math.abs(sumHlsPlaylistDurationSec(snippedM3u8) - 19.968) < 0.01);

  const fullM3u8 = [
    '#EXTM3U',
    ...Array.from({ length: 20 }, (_, i) => `#EXTINF:10.0,\nhttps://cf.sndcdn.com/s${i}.m4s`),
    '#EXT-X-ENDLIST',
  ].join('\n');
  assert.equal(sumHlsPlaylistDurationSec(fullM3u8), 200);
  assert.equal(sumHlsPlaylistDurationSec(''), 0);
});

test('getBoundedRangeEndFromZero returns inclusive end offset only for bounded start-at-zero requests', () => {
  assert.equal(getBoundedRangeEndFromZero('bytes=0-65535'), 65535);
  assert.equal(getBoundedRangeEndFromZero('bytes=0-'), null);
  assert.equal(getBoundedRangeEndFromZero('bytes=100-500'), null);
  assert.equal(getBoundedRangeEndFromZero(undefined), null);
});

test('sliceSegmentForByteLimit respects optional byte cap without truncating unbounded streams', () => {
  const seg = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const unbounded = sliceSegmentForByteLimit(seg, 0, null);
  assert.equal(unbounded.chunk.byteLength, 6);
  assert.equal(unbounded.reachedLimit, false);

  const partial = sliceSegmentForByteLimit(seg, 0, 4);
  assert.deepEqual(Array.from(partial.chunk), [1, 2, 3, 4]);
  assert.equal(partial.reachedLimit, true);

  const continues = sliceSegmentForByteLimit(seg, 0, 10);
  assert.equal(continues.chunk.byteLength, 6);
  assert.equal(continues.reachedLimit, false);

  const alreadyAtLimit = sliceSegmentForByteLimit(seg, 10, 10);
  assert.equal(alreadyAtLimit.chunk.byteLength, 0);
  assert.equal(alreadyAtLimit.reachedLimit, true);
});
