import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBufferedAheadSec,
  selectNextFallbackCandidates,
  evaluateStreamInstability,
  StreamPrefetchBuffer,
  type PrefetchAudioLike,
  type StreamHealthSnapshot,
} from './streamPrefetchBuffer';

function makeHealthySnapshot(overrides: Partial<StreamHealthSnapshot> = {}): StreamHealthSnapshot {
  return {
    activeUrl: 'https://aac.saavncdn.com/430/song_320.mp4',
    isPlaying: true,
    isOffline: false,
    usingSynthFallback: false,
    currentTime: 25,
    duration: 210,
    readyState: 4,
    bufferedRanges: [{ start: 0, end: 60 }],
    recentStallTimestamps: [],
    stallStartedAt: null,
    loadStartedAt: 10_000,
    hasReachedCanPlay: true,
    hasRecoveryError: false,
    now: 25_000,
    ...overrides,
  };
}

function createFakeAudioFactory() {
  const created: Array<{
    el: PrefetchAudioLike;
    listeners: Record<string, Set<() => void>>;
    loadCalls: number;
    pauseCalls: number;
    removedSrc: boolean;
  }> = [];

  const factory = (): PrefetchAudioLike => {
    const listeners: Record<string, Set<() => void>> = {};
    const record = {
      listeners,
      loadCalls: 0,
      pauseCalls: 0,
      removedSrc: false,
      el: {
        crossOrigin: null as string | null,
        preload: '',
        muted: false,
        volume: 1,
        src: '',
        pause() {
          record.pauseCalls += 1;
        },
        load() {
          record.loadCalls += 1;
        },
        removeAttribute(name: string) {
          if (name === 'src') {
            record.removedSrc = true;
            record.el.src = '';
          }
        },
        addEventListener(type: string, fn: () => void) {
          if (!listeners[type]) listeners[type] = new Set();
          listeners[type].add(fn);
        },
        removeEventListener(type: string, fn: () => void) {
          listeners[type]?.delete(fn);
        },
      },
    };
    created.push(record);
    return record.el;
  };

  return { factory, created };
}

test('computeBufferedAheadSec calculates continuous buffered runway across multiple ranges', () => {
  assert.equal(computeBufferedAheadSec([], 10), 0);
  assert.equal(
    computeBufferedAheadSec(
      [
        { start: 0, end: 15 },
        { start: 30, end: 52 },
      ],
      32
    ),
    20
  );
  assert.equal(
    computeBufferedAheadSec([{ start: 0, end: 10 }], 25),
    0
  );
});

test('selectNextFallbackCandidates picks next two unique prefetchable candidates after activeIndex', () => {
  const list = [
    'https://aac.saavncdn.com/primary.mp4',
    '/api/spotify/stream?id=abc&title=Test',
    '/api/spotify/stream/sc?scId=101',
    'blob:http://localhost:3000/local-only',
    '/api/spotify/stream/sc?scId=101',
    'https://cdn.example.com/fallback2.mp3',
    'https://cdn.example.com/fallback3.mp3',
  ];

  assert.deepEqual(selectNextFallbackCandidates(list, 0, 2), [
    '/api/spotify/stream/sc?scId=101',
    'https://cdn.example.com/fallback2.mp3',
  ]);

  assert.deepEqual(
    selectNextFallbackCandidates(list, 0, 2, new Set(['/api/spotify/stream/sc?scId=101'])),
    ['https://cdn.example.com/fallback2.mp3']
  );

  assert.deepEqual(
    selectNextFallbackCandidates(
      list,
      0,
      2,
      new Set(['/api/spotify/stream/sc?scId=101', 'https://cdn.example.com/fallback2.mp3'])
    ),
    []
  );

  // Once playback advances to index 2 (scId=101), the next two window shifts to fallback2 & fallback3
  assert.deepEqual(
    selectNextFallbackCandidates(
      list,
      2,
      2,
      new Set(['https://cdn.example.com/fallback2.mp3'])
    ),
    ['https://cdn.example.com/fallback3.mp3']
  );

  assert.deepEqual(selectNextFallbackCandidates(list, list.length - 1, 2), []);
});

test('evaluateStreamInstability returns false for healthy playback, near-EOF, offline, and blob streams', () => {
  assert.equal(evaluateStreamInstability(makeHealthySnapshot()).unstable, false);

  // Near end of track with small remaining buffer is NOT unstable
  assert.equal(
    evaluateStreamInstability(
      makeHealthySnapshot({
        currentTime: 206,
        duration: 210,
        readyState: 3,
        bufferedRanges: [{ start: 0, end: 208 }],
      })
    ).unstable,
    false
  );

  // Offline mode or local blob URL never triggers remote prefetch
  assert.equal(
    evaluateStreamInstability(
      makeHealthySnapshot({
        isOffline: true,
        hasRecoveryError: true,
      })
    ).unstable,
    false
  );
  assert.equal(
    evaluateStreamInstability(
      makeHealthySnapshot({
        activeUrl: 'blob:http://localhost:3000/offline-track',
        hasRecoveryError: true,
      })
    ).unstable,
    false
  );
});

test('evaluateStreamInstability detects low buffer, repeated stalls, prolonged stall, slow startup, and recovery error', () => {
  const lowBuf = evaluateStreamInstability(
    makeHealthySnapshot({
      currentTime: 40,
      duration: 210,
      readyState: 2,
      bufferedRanges: [{ start: 0, end: 42.5 }],
    })
  );
  assert.equal(lowBuf.unstable, true);
  assert.equal(lowBuf.reason, 'low_buffer');

  const repeated = evaluateStreamInstability(
    makeHealthySnapshot({
      recentStallTimestamps: [18_000, 22_000],
      now: 25_000,
    })
  );
  assert.equal(repeated.unstable, true);
  assert.equal(repeated.reason, 'repeated_stalls');

  const prolonged = evaluateStreamInstability(
    makeHealthySnapshot({
      stallStartedAt: 23_000,
      now: 25_000,
    })
  );
  assert.equal(prolonged.unstable, true);
  assert.equal(prolonged.reason, 'prolonged_stall');

  const slowStart = evaluateStreamInstability(
    makeHealthySnapshot({
      hasReachedCanPlay: false,
      loadStartedAt: 20_000,
      now: 23_000,
    })
  );
  assert.equal(slowStart.unstable, true);
  assert.equal(slowStart.reason, 'slow_startup');

  const recovery = evaluateStreamInstability(
    makeHealthySnapshot({
      hasRecoveryError: true,
    })
  );
  assert.equal(recovery.unstable, true);
  assert.equal(recovery.reason, 'recovery_error');
});

test('StreamPrefetchBuffer preloads next 2 fallbacks, warms same-origin stream routes, deduplicates, and cleans up on reset', async () => {
  const { factory, created } = createFakeAudioFactory();
  const fetchCalls: Array<{ url: string; range?: string; aborted: boolean }> = [];

  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = init?.headers as Record<string, string> | undefined;
    const call = { url, range: headers?.Range, aborted: false };
    init?.signal?.addEventListener('abort', () => {
      call.aborted = true;
    });
    fetchCalls.push(call);
    return new Response(new Uint8Array([1, 2, 3, 4]), { status: 206 });
  }) as unknown as typeof fetch;

  const buffer = new StreamPrefetchBuffer({
    createAudio: factory,
    fetchFn: fakeFetch,
  });

  const candidates = [
    'https://aac.saavncdn.com/primary.mp4',
    '/api/spotify/stream/sc?scId=2441587674',
    'https://aac.saavncdn.com/backup2.mp4',
    'https://aac.saavncdn.com/backup3.mp4',
  ];

  const started = buffer.prefetchNextCandidates(candidates, 0);
  assert.deepEqual(started, [
    '/api/spotify/stream/sc?scId=2441587674',
    'https://aac.saavncdn.com/backup2.mp4',
  ]);
  assert.equal(created.length, 2);
  assert.equal(created[0].el.preload, 'auto');
  assert.equal(created[0].el.crossOrigin, 'anonymous');
  assert.equal(created[0].el.muted, true);
  assert.equal(created[0].loadCalls, 1);

  // Only same-origin /api/spotify/stream/ route triggers explicit range warm fetch
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, '/api/spotify/stream/sc?scId=2441587674');
  assert.equal(fetchCalls[0].range, 'bytes=0-262143');

  // Calling again at same index does not duplicate already-tracked URLs
  const secondCall = buffer.prefetchNextCandidates(candidates, 0);
  assert.deepEqual(secondCall, []);
  assert.equal(created.length, 2);

  // Simulate canplay marking backup2 ready
  created[1].listeners.canplay?.forEach((fn) => fn());
  assert.equal(buffer.getStatus('https://aac.saavncdn.com/backup2.mp4'), 'ready');

  // Releasing promoted candidate tears down only that slot
  buffer.releaseUrl('/api/spotify/stream/sc?scId=2441587674');
  assert.equal(created[0].removedSrc, true);
  assert.equal(buffer.hasPrefetched('/api/spotify/stream/sc?scId=2441587674'), false);
  assert.equal(buffer.hasPrefetched('https://aac.saavncdn.com/backup2.mp4'), true);

  // Reset tears down all remaining slots
  buffer.reset();
  assert.equal(created[1].removedSrc, true);
  assert.deepEqual(buffer.getPrefetchedUrls(), []);
});
