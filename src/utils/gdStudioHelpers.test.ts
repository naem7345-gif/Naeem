import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isAllowedGdSource,
  estimateAudioDurationSec,
  isTruncatedGdStreamSize,
  isSafeGdUpstreamAudioUrl,
  buildGdStreamProxyPath,
} from './gdStudioHelpers';

test('isAllowedGdSource validates only supported full-track sources', () => {
  assert.equal(isAllowedGdSource('joox'), true);
  assert.equal(isAllowedGdSource('netease'), true);
  assert.equal(isAllowedGdSource('kuwo'), true);
  assert.equal(isAllowedGdSource('kugou'), true);
  assert.equal(isAllowedGdSource('spotify'), false);
  assert.equal(isAllowedGdSource('../etc/passwd'), false);
  assert.equal(isAllowedGdSource(null), false);
});

test('estimateAudioDurationSec computes accurate duration from byte size and bitrate', () => {
  // Levitating: 8,155,676 bytes at 320kbps -> ~204s (3:24)
  assert.equal(estimateAudioDurationSec(8155676, 320), 204);
  // Mockingbird: 10,053,273 bytes at 320kbps -> ~251s (4:11)
  assert.equal(estimateAudioDurationSec(10053273, 320), 251);
  // 30s VIP trial at 128kbps -> 480,000 bytes -> ~30s
  assert.equal(estimateAudioDurationSec(480000, 128), 30);
  assert.equal(estimateAudioDurationSec(0, 320), 0);
  assert.equal(estimateAudioDurationSec(8000000, 0), 0);
});

test('isTruncatedGdStreamSize rejects 30s VIP trials while accepting full 3-5 min tracks', () => {
  // Full 320kbps tracks pass
  assert.equal(isTruncatedGdStreamSize(8155676, 320, 204), false);
  assert.equal(isTruncatedGdStreamSize(6304958, 320, 158), false);
  // 30s VIP trial at 128kbps (~480KB) or 320kbps (~1.2MB) on a 204s track -> rejected!
  assert.equal(isTruncatedGdStreamSize(480000, 128, 204), true);
  assert.equal(isTruncatedGdStreamSize(1200000, 320, 204), true);
  // Even without expectedDurationSec, obvious 29s clips are rejected
  assert.equal(isTruncatedGdStreamSize(460000, 128, undefined), true);
});

test('isSafeGdUpstreamAudioUrl allows public CDN URLs and blocks loopback/private SSRF targets', () => {
  assert.equal(isSafeGdUpstreamAudioUrl('https://hk.stream.music.joox.com/M800abc.mp3'), true);
  assert.equal(isSafeGdUpstreamAudioUrl('https://m801.music.126.net/20261201/song.mp3'), true);
  assert.equal(isSafeGdUpstreamAudioUrl('http://m701.music.126.net/song.mp3'), true);
  assert.equal(isSafeGdUpstreamAudioUrl('http://127.0.0.1:3000/secret'), false);
  assert.equal(isSafeGdUpstreamAudioUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeGdUpstreamAudioUrl('http://localhost/admin'), false);
  assert.equal(isSafeGdUpstreamAudioUrl('http://10.0.0.1/internal'), false);
  assert.equal(isSafeGdUpstreamAudioUrl('file:///etc/passwd'), false);
});

test('buildGdStreamProxyPath encodes source, track ID, and expected duration safely', () => {
  assert.equal(
    buildGdStreamProxyPath('joox', 'UcT62Zu1vyivEptffbRymQ==', 204),
    '/api/spotify/stream/gd?source=joox&id=UcT62Zu1vyivEptffbRymQ%3D%3D&dur=204'
  );
  assert.equal(
    buildGdStreamProxyPath('netease', '1433934518'),
    '/api/spotify/stream/gd?source=netease&id=1433934518'
  );
});
