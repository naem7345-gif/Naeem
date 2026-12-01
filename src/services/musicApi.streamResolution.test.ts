import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCachedTrackStreamCandidates,
  hasOnlyPreviewCachedCandidates,
  invalidateCachedTrackStream,
  resolveTrackStreamCandidates,
} from './musicApi';

const originalFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('resolveTrackStreamCandidates does not short-circuit on 30s preview or dead headphonix URLs and returns full-length streams first', async () => {
  const trackId = 'test-preview-shortcircuit-1';
  invalidateCachedTrackStream(trackId);

  const fetchedUrls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    fetchedUrls.push(url);
    return new Response(
      JSON.stringify({
        streamUrl: '/api/spotify/stream/gd?source=joox&id=full-1',
        fallbackStreamUrl: 'https://p.scdn.co/mp3-preview/short30',
        candidates: [
          'https://p.scdn.co/mp3-preview/short30',
          '/api/spotify/stream/gd?source=joox&id=full-1',
          '/api/spotify/stream/sc?scId=777',
          'https://headphonix2.vercel.app/api/v1/track/1/stream',
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const candidates = await resolveTrackStreamCandidates({
    id: trackId,
    title: 'Levitating',
    artist: 'Dua Lipa',
    duration: 203,
    streamUrl: 'https://p.scdn.co/mp3-preview/short30',
    fallbackStreamUrl: 'https://p.scdn.co/mp3-preview/short30',
  });

  assert.equal(fetchedUrls.length, 1);
  assert.match(fetchedUrls[0], /\/api\/spotify\/stream\/url\?/);
  assert.deepEqual(candidates, [
    '/api/spotify/stream/gd?source=joox&id=full-1',
    '/api/spotify/stream/sc?scId=777',
    'https://p.scdn.co/mp3-preview/short30',
  ]);
  assert.deepEqual(
    getCachedTrackStreamCandidates(trackId, { expectedDurationSec: 203, allowPreviewOnly: false }),
    candidates
  );
  assert.equal(hasOnlyPreviewCachedCandidates(trackId), false);
});

test('resolveTrackStreamCandidates never poisons cache on transient network error and upgrades preview-only cache with nocache=1', async () => {
  const trackId = 'test-preview-upgrade-2';
  invalidateCachedTrackStream(trackId);

  let callCount = 0;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    callCount += 1;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    requestedUrls.push(url);

    if (callCount === 1) {
      throw new Error('Transient network drop');
    }
    if (callCount === 2) {
      return new Response(
        JSON.stringify({
          streamUrl: 'https://p.scdn.co/mp3-preview/only-preview',
          candidates: ['https://p.scdn.co/mp3-preview/only-preview'],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        streamUrl: '/api/spotify/stream/gd?source=netease&id=full-2',
        candidates: [
          '/api/spotify/stream/gd?source=netease&id=full-2',
          'https://p.scdn.co/mp3-preview/only-preview',
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as typeof fetch;

  const track = {
    id: trackId,
    title: 'Mockingbird',
    artist: 'Eminem',
    duration: 250,
    streamUrl: 'https://headphonix2.vercel.app/api/v1/track/2/stream',
    fallbackStreamUrl: 'https://p.scdn.co/mp3-preview/only-preview',
  };

  // Call 1: transient failure -> returns preview fallback WITHOUT caching it
  const first = await resolveTrackStreamCandidates(track);
  assert.deepEqual(first, ['https://p.scdn.co/mp3-preview/only-preview']);
  assert.deepEqual(getCachedTrackStreamCandidates(trackId), []);

  // Call 2: backend returns preview-only -> flagged as preview-only, rejected when full-length is required
  const second = await resolveTrackStreamCandidates(track);
  assert.deepEqual(second, ['https://p.scdn.co/mp3-preview/only-preview']);
  assert.equal(hasOnlyPreviewCachedCandidates(trackId), true);
  assert.deepEqual(
    getCachedTrackStreamCandidates(trackId, { expectedDurationSec: 250, allowPreviewOnly: false }),
    []
  );

  // Call 3: re-resolving automatically bypasses server cache (nocache=1) and upgrades to full-length stream
  const third = await resolveTrackStreamCandidates(track);
  assert.match(requestedUrls[2], /nocache=1/);
  assert.deepEqual(third, [
    '/api/spotify/stream/gd?source=netease&id=full-2',
    'https://p.scdn.co/mp3-preview/only-preview',
  ]);
  assert.equal(hasOnlyPreviewCachedCandidates(trackId), false);
});
