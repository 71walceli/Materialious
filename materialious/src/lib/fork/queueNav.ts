// Fork: queue navigation that keeps videos in the queue until they finish playing.
//
// Upstream removed a queued video as soon as it was opened. Here the playing video stays in the
// queue; "next" and "previous" move relative to it, and a video is removed only when it plays to
// the end or the user removes it.
import { get } from 'svelte/store';
import { videoQueueStore, type QueuedVideo } from '#lib/stores/videoQueue';
import { queueNeighbours } from './queueOrder';

/**
 * Next queued video after `currentVideoId`. When `finished` is true, the current video played to
 * the end and is removed from the queue.
 */
export function nextQueuedVideo(currentVideoId: string, finished: boolean): QueuedVideo | undefined {
	const { next } = queueNeighbours(get(videoQueueStore), currentVideoId);
	if (finished) {
		videoQueueStore.update((queue) => queue.filter((video) => video.videoId !== currentVideoId));
	}
	return next;
}

export function previousQueuedVideo(currentVideoId: string): QueuedVideo | undefined {
	return queueNeighbours(get(videoQueueStore), currentVideoId).previous;
}
