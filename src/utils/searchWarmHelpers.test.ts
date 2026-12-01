import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSearchWarmBatches,
  collectVisibleSearchTracks,
  selectUpcomingQueueTracks,
  shouldFastReturnStreamCandidates,
  shouldWarmAudioByteRange,
} from './searchWarmHelpers';
import { Track } from '../types/spotify';

function makeTrack(id: string, title = `Song ${id}`): Track {
  return {
    id,
    title,
    artist: 'Test Artist',
    album: 'Test Album',
    coverUrl: 'https://example.com/cover.jpg',
    duration: 210,
    streamUrl: `/api/spotify/stream?id=${id}`,
  };
}

describe('buildSearchWarmBatches', () => {
  it('batches tracks beyond the first 3 into ordered chunks while skipping cached IDs', () => {
    const tracks = Array.from({ length: 14 }, (_, i) => makeTrack(`t${i + 1}`));
    const skip = new Set(['t1', 't2']);

    const batches = buildSearchWarmBatches(tracks, skip, { maxTotal: 12, batchSize: 5 });

    assert.equal(batches.length, 3);
    assert.deepEqual(
      batches[0].map((t) => t.id),
      ['t3', 't4', 't5', 't6', 't7']
    );
    assert.deepEqual(
      batches[1].map((t) => t.id),
      ['t8', 't9', 't10', 't11', 't12']
    );
    assert.deepEqual(
      batches[2].map((t) => t.id),
      ['t13', 't14']
    );
  });

  it('deduplicates repeated track IDs and respects maxTotal cap', () => {
    const tracks = [
      makeTrack('a'),
      makeTrack('b'),
      makeTrack('a'),
      makeTrack('c'),
      makeTrack('d'),
      makeTrack('e'),
    ];
    const batches = buildSearchWarmBatches(tracks, new Set(), { maxTotal: 4, batchSize: 2 });

    assert.deepEqual(
      batches.map((b) => b.map((t) => t.id)),
      [
        ['a', 'b'],
        ['c', 'd'],
      ]
    );
  });

  it('returns empty array when all tracks are already cached', () => {
    const tracks = [makeTrack('x1'), makeTrack('x2')];
    const batches = buildSearchWarmBatches(tracks, new Set(['x1', 'x2']));
    assert.deepEqual(batches, []);
  });
});

describe('collectVisibleSearchTracks', () => {
  it('includes all visible All-tab songs (including #4 through #16) plus top podcasts', () => {
    const tracks = Array.from({ length: 20 }, (_, i) => makeTrack(`s${i + 1}`));
    const pods = Array.from({ length: 6 }, (_, i) => makeTrack(`p${i + 1}`));

    const selected = collectVisibleSearchTracks(tracks, pods, 'all');

    assert.equal(selected.length, 20);
    assert.equal(selected[0].id, 's1');
    assert.equal(selected[3].id, 's4');
    assert.equal(selected[9].id, 's10');
    assert.equal(selected[15].id, 's16');
    assert.equal(selected[16].id, 'p1');
    assert.equal(selected[19].id, 'p4');
  });

  it('expands warming up to 24 songs when the Songs tab is active', () => {
    const tracks = Array.from({ length: 30 }, (_, i) => makeTrack(`s${i + 1}`));
    const selected = collectVisibleSearchTracks(tracks, [], 'songs');
    assert.equal(selected.length, 24);
    assert.equal(selected[23].id, 's24');
  });

  it('prioritizes podcast episodes when the Podcasts tab is active', () => {
    const tracks = Array.from({ length: 10 }, (_, i) => makeTrack(`s${i + 1}`));
    const pods = Array.from({ length: 14 }, (_, i) => makeTrack(`p${i + 1}`));
    const selected = collectVisibleSearchTracks(tracks, pods, 'podcasts');

    assert.equal(selected[0].id, 'p1');
    assert.equal(selected[11].id, 'p12');
    assert.equal(selected[12].id, 's1');
    assert.equal(selected.length, 18);
  });
});

describe('shouldWarmAudioByteRange', () => {
  it('returns true for local SoundCloud and proxy stream routes only', () => {
    assert.equal(shouldWarmAudioByteRange('/api/spotify/stream/sc?scId=12345'), true);
    assert.equal(shouldWarmAudioByteRange('/api/spotify/stream/proxy?url=https%3A%2F%2Fa.b'), true);
    assert.equal(shouldWarmAudioByteRange('https://aac.saavncdn.com/abc/track.mp4'), false);
    assert.equal(shouldWarmAudioByteRange(null), false);
  });
});

describe('shouldFastReturnStreamCandidates', () => {
  it('returns true when a high-confidence full-length stream is present', () => {
    assert.equal(
      shouldFastReturnStreamCandidates([
        { url: 'https://aac.saavncdn.com/x.mp4', score: 380, isFullLength: true },
      ]),
      true
    );
  });

  it('returns false when only 30s previews, low-score, or unverified-artist matches exist', () => {
    assert.equal(
      shouldFastReturnStreamCandidates([
        { url: 'https://p.scdn.co/mp3-preview/abc', score: 420, isFullLength: false, artistVerified: true },
        { url: 'https://aac.saavncdn.com/low.mp4', score: 260, isFullLength: true, artistVerified: true },
        { url: 'https://aac.saavncdn.com/fake.mp4', score: 410, isFullLength: true, artistVerified: false },
      ]),
      false
    );
  });
});

describe('selectUpcomingQueueTracks', () => {
  it('returns the next N tracks after currentIndex excluding current track', () => {
    const queue = Array.from({ length: 8 }, (_, i) => makeTrack(`q${i}`));
    const next = selectUpcomingQueueTracks(queue, 2, 4);
    assert.deepEqual(
      next.map((t) => t.id),
      ['q3', 'q4', 'q5', 'q6']
    );
  });
});
