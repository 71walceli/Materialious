// Fork-only: uses the signed-in Invidious account's watch history as the source of truth.
// Invidious stores only video IDs (newest last, no time or progress). Titles etc. come from
// the browser's own history when available, else from /api/v1/videos/:id (cached in a
// separate IndexedDB database so upstream schema versions are never touched).
// Playback progress stays per browser until the Invidious fork stores it server-side.
import Dexie, { type Table } from 'dexie';
import { get } from 'svelte/store';
import { invidiousInstanceStore } from '#lib/store';
import type { VideoWatchHistory } from '#lib/api/model';
import { buildAuthHeaders, buildPath, fetchErrorHandle } from '#lib/api/invidious/request';
import { mapLimited } from './invidiousSync';

const ID_PAGE_SIZE = 1500; // Invidious MAX_ITEMS_PER_PAGE
const ID_CACHE_TTL_MS = 5 * 60 * 1000;
export const HISTORY_PAGE_SIZE = 30;
const METADATA_CONCURRENCY = 4;

interface VideoMeta {
	videoId: string;
	title: string;
	author: string;
	authorId?: string;
	lengthSeconds: number;
	fetched: Date;
}

class ForkDb extends Dexie {
	videoMeta!: Table<VideoMeta>;
	constructor() {
		super('materialious-fork');
		this.version(1).stores({ videoMeta: 'videoId' });
	}
}
const forkDb = new ForkDb();

let watchedNewestFirst: string[] | null = null;
let watchedSet = new Set<string>();
let loadedAt = 0;
let loading: Promise<string[]> | null = null;
const postedThisSession = new Set<string>();

function setWatched(ids: string[]): void {
	watchedNewestFirst = ids;
	watchedSet = new Set(ids);
	loadedAt = Date.now();
}

/** Reset caches, e.g. after signing in as someone else. */
export function resetInvidiousHistoryCache(): void {
	watchedNewestFirst = null;
	watchedSet = new Set();
	loadedAt = 0;
	postedThisSession.clear();
}

async function fetchAllWatchedIds(): Promise<string[]> {
	const ids: string[] = [];
	for (let page = 1; page < 1000; page++) {
		const url = buildPath('auth/history');
		url.searchParams.set('page', page.toString());
		url.searchParams.set('max_results', ID_PAGE_SIZE.toString());
		const resp = await fetchErrorHandle(await fetch(url, buildAuthHeaders()));
		const chunk: string[] = await resp.json();
		ids.push(...chunk);
		if (chunk.length < ID_PAGE_SIZE) break;
	}
	return ids; // Invidious returns newest first.
}

/** All watched IDs, newest first. Cached for a few minutes. */
export async function getWatchedIds(force = false): Promise<string[]> {
	if (!force && watchedNewestFirst && Date.now() - loadedAt < ID_CACHE_TTL_MS) {
		return watchedNewestFirst;
	}
	if (!loading) {
		loading = fetchAllWatchedIds()
			.then((ids) => {
				setWatched(ids);
				return ids;
			})
			.finally(() => {
				loading = null;
			});
	}
	return loading;
}

/** Mark a video watched on Invidious once per page load (not on every progress save). */
export async function markWatchedInvidious(videoId: string): Promise<void> {
	if (postedThisSession.has(videoId)) return;
	postedThisSession.add(videoId);
	try {
		await fetchErrorHandle(
			await fetch(buildPath(`auth/history/${videoId}`), { method: 'POST', ...buildAuthHeaders() })
		);
		if (watchedNewestFirst) {
			setWatched([videoId, ...watchedNewestFirst.filter((id) => id !== videoId)]);
		}
	} catch (error) {
		postedThisSession.delete(videoId);
		throw error;
	}
}

export async function markUnwatchedInvidious(videoId: string): Promise<void> {
	await fetchErrorHandle(
		await fetch(buildPath(`auth/history/${videoId}`), { method: 'DELETE', ...buildAuthHeaders() })
	);
	postedThisSession.delete(videoId);
	if (watchedNewestFirst) setWatched(watchedNewestFirst.filter((id) => id !== videoId));
}

export async function clearInvidiousHistory(): Promise<void> {
	await fetchErrorHandle(
		await fetch(buildPath('auth/history'), { method: 'DELETE', ...buildAuthHeaders() })
	);
	postedThisSession.clear();
	setWatched([]);
}

function thumbnailFor(videoId: string): string {
	const instance = (get(invidiousInstanceStore) ?? '').replace(/\/$/, '');
	return `${instance}/vi/${videoId}/mqdefault.jpg`;
}

async function getMeta(videoId: string): Promise<VideoMeta | undefined> {
	const cached = await forkDb.videoMeta.get(videoId);
	if (cached) return cached;
	try {
		const resp = await fetchErrorHandle(await fetch(buildPath(`videos/${videoId}`)));
		const video = await resp.json();
		const meta: VideoMeta = {
			videoId,
			title: video.title ?? videoId,
			author: video.author ?? '',
			authorId: video.authorId,
			lengthSeconds: video.lengthSeconds ?? 0,
			fetched: new Date()
		};
		await forkDb.videoMeta.put(meta);
		return meta;
	} catch {
		return undefined; // Removed/private video: shown with its ID as the title.
	}
}

function toHistory(
	videoId: string,
	local: VideoWatchHistory | undefined,
	meta: VideoMeta | undefined
): VideoWatchHistory {
	if (local) return local;
	return {
		type: 'historyVideo',
		id: videoId,
		videoId,
		title: meta?.title ?? videoId,
		author: meta?.author ?? '',
		authorId: meta?.authorId,
		lengthSeconds: meta?.lengthSeconds ?? 0,
		thumbnail: thumbnailFor(videoId),
		// Invidious keeps no watch time or progress.
		watched: new Date(0),
		progress: 0
	};
}

/**
 * History in Invidious order. `localLookup` returns this browser's entries (with progress).
 * With `videoIds`, returns only those that are watched (for tile markers, no network
 * metadata lookups). Otherwise returns one page of HISTORY_PAGE_SIZE.
 */
export async function getInvidiousWatchHistory(
	options: { page?: number; videoIds?: string[] },
	localLookup: (ids: string[]) => Promise<(VideoWatchHistory | undefined)[]>
): Promise<VideoWatchHistory[]> {
	const ids = await getWatchedIds();

	if (options.videoIds) {
		const watched = options.videoIds.filter((id) => watchedSet.has(id));
		const locals = await localLookup(watched);
		return watched.map((id, i) => toHistory(id, locals[i], undefined));
	}

	const page = options.page ?? 1;
	const pageIds = ids.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE);
	const locals = await localLookup(pageIds);
	return mapLimited(pageIds, METADATA_CONCURRENCY, async (id) => {
		const index = pageIds.indexOf(id);
		const local = locals[index];
		return toHistory(id, local, local ? undefined : await getMeta(id));
	});
}

/** Push this browser's history entries that Invidious doesn't have yet (oldest first). */
export async function pushLocalOnlyHistory(local: VideoWatchHistory[]): Promise<number> {
	const ids = await getWatchedIds();
	const known = new Set(ids);
	const missing = local
		.filter((entry) => !known.has(entry.videoId))
		.sort((a, b) => new Date(a.watched).getTime() - new Date(b.watched).getTime());
	for (const entry of missing) await markWatchedInvidious(entry.videoId);
	return missing.length;
}
