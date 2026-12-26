import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from './storage';

export interface QueuedVideo {
	videoId: string;
	title: string;
	author: string;
	thumbnail?: string;
	viewCountText?: string;
	// Fork: needed for the thumbnail's watch-progress bar (unknown length showed a full bar).
	lengthSeconds?: number;
}

// Fork: persisted so the queue survives reloads; also mirrored to Invidious (src/lib/fork/queueSync.ts).
export const videoQueueStore: Writable<QueuedVideo[]> = persist(
	writable([]),
	createStorage(),
	'videoQueue'
);

export function addVideoToQueue(video: QueuedVideo): void {
	videoQueueStore.update((queue) =>
		queue.some((queued) => queued.videoId === video.videoId) ? queue : [...queue, video]
	);
}

export function removeVideoFromQueue(videoId: string): void {
	videoQueueStore.update((queue) => queue.filter((video) => video.videoId !== videoId));
}

export function takeNextQueuedVideo(): QueuedVideo | undefined {
	let next: QueuedVideo | undefined;
	videoQueueStore.update((queue) => {
		[next, ...queue] = queue;
		return queue;
	});
	return next;
}
