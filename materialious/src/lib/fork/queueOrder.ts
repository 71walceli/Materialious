// Fork: pure queue-order helper (no imports, so it can be unit-tested on its own).

/** Videos around `currentVideoId` in `queue`. If it is not queued, the first item comes next. */
export function queueNeighbours<T extends { videoId: string }>(
	queue: readonly T[],
	currentVideoId: string
): { previous?: T; next?: T } {
	const index = queue.findIndex((video) => video.videoId === currentVideoId);
	if (index === -1) return { next: queue[0] };
	return { previous: queue[index - 1], next: queue[index + 1] };
}
