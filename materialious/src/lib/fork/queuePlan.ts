// Pure planning logic for mirroring the local queue into an Invidious playlist.
// Invidious playlists support only "append" and "delete by indexId", so the plan keeps
// the longest run of server items that already matches the start of the desired queue
// (in order), deletes everything else, and appends the rest.

export interface ServerItem {
	videoId: string;
	indexId: string;
}

export interface QueuePlan {
	deleteIndexIds: string[];
	appendVideoIds: string[];
}

export function planQueueSync(server: ServerItem[], desired: string[]): QueuePlan {
	const kept = new Set<string>();
	let cursor = 0;
	let matched = 0;

	for (const videoId of desired) {
		let found = -1;
		for (let i = cursor; i < server.length; i++) {
			if (server[i].videoId === videoId) {
				found = i;
				break;
			}
		}
		if (found === -1) break;
		kept.add(server[found].indexId);
		cursor = found + 1;
		matched++;
	}

	return {
		deleteIndexIds: server.filter((item) => !kept.has(item.indexId)).map((item) => item.indexId),
		appendVideoIds: desired.slice(matched)
	};
}
