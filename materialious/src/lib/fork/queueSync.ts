// Fork-only: keeps the play queue in a private Invidious playlist so it survives reloads,
// cleared browser data and other devices. The browser copy (persisted store) is a cache;
// when signed in with Invidious, the playlist is the source of truth on startup.
import { get } from 'svelte/store';
import { invidiousAuthStore, invidiousInstanceStore, videoQueueStore } from '#lib/store';
import type { QueuedVideo } from '#lib/stores/videoQueue';
import {
	addPlaylistVideoInvidious,
	getPersonalPlaylistsInvidious,
	getPlaylistInvidious,
	postPersonalPlaylistInvidious,
	removePlaylistVideoInvidious
} from '#lib/api/invidious/playlist';
import { invalidatePersonalPlaylists } from '#lib/api/index';
import type { PlaylistPageVideo } from '#lib/api/model';
import { createSerialQueue, isInvidiousSyncActive } from './invidiousSync';
import { planQueueSync, type ServerItem } from './queuePlan';

export const QUEUE_PLAYLIST_TITLE = 'Queue (Materialious)';
const PUSH_DEBOUNCE_MS = 800;
const MAX_PAGES = 20;

const serial = createSerialQueue();
let playlistId: string | null = null;
let applyingRemote = false;
let pulledForToken: string | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function thumbnailFor(videoId: string): string {
	const instance = (get(invidiousInstanceStore) ?? '').replace(/\/$/, '');
	return `${instance}/vi/${videoId}/mqdefault.jpg`;
}

async function findPlaylistId(create: boolean): Promise<string | null> {
	if (playlistId) return playlistId;
	const playlists = await getPersonalPlaylistsInvidious();
	const existing = playlists.find((playlist) => playlist.title === QUEUE_PLAYLIST_TITLE);
	if (existing) {
		playlistId = existing.playlistId;
		return playlistId;
	}
	if (!create) return null;
	playlistId = await postPersonalPlaylistInvidious(QUEUE_PLAYLIST_TITLE, 'private');
	return playlistId;
}

async function readServerVideos(id: string): Promise<PlaylistPageVideo[]> {
	const seen = new Set<string>();
	const videos: PlaylistPageVideo[] = [];
	for (let page = 1; page <= MAX_PAGES; page++) {
		const result = await getPlaylistInvidious(id, page);
		const fresh = (result.videos ?? []).filter((video) => !seen.has(video.indexId));
		if (fresh.length === 0) break;
		for (const video of fresh) {
			seen.add(video.indexId);
			videos.push(video);
		}
		if (videos.length >= (result.videoCount ?? 0)) break;
	}
	return videos;
}

async function pull(): Promise<void> {
	const id = await findPlaylistId(false);
	const local = get(videoQueueStore);
	if (!id) {
		if (local.length > 0) schedulePush();
		return;
	}

	const server = await readServerVideos(id);
	const merged: QueuedVideo[] = server.map((video) => ({
		videoId: video.videoId,
		title: video.title,
		author: video.author,
		lengthSeconds: video.lengthSeconds,
		thumbnail: thumbnailFor(video.videoId)
	}));
	// Keep videos queued in this browser that the server doesn't have yet (e.g. added offline).
	const serverIds = new Set(merged.map((video) => video.videoId));
	const localOnly = local.filter((video) => !serverIds.has(video.videoId));

	applyingRemote = true;
	try {
		videoQueueStore.set([...merged, ...localOnly]);
	} finally {
		applyingRemote = false;
	}
	if (localOnly.length > 0) schedulePush();
}

async function push(): Promise<void> {
	if (!isInvidiousSyncActive()) return;
	const desired = get(videoQueueStore).map((video) => video.videoId);
	const id = await findPlaylistId(desired.length > 0);
	if (!id) return;

	const server: ServerItem[] = (await readServerVideos(id)).map((video) => ({
		videoId: video.videoId,
		indexId: video.indexId
	}));
	const plan = planQueueSync(server, desired);
	if (plan.deleteIndexIds.length === 0 && plan.appendVideoIds.length === 0) return;

	// Sequential on purpose: Invidious rewrites the playlist index on every change.
	for (const indexId of plan.deleteIndexIds) await removePlaylistVideoInvidious(id, indexId);
	for (const videoId of plan.appendVideoIds) await addPlaylistVideoInvidious(id, videoId);
	invalidatePersonalPlaylists();
}

function schedulePush(): void {
	if (pushTimer) clearTimeout(pushTimer);
	pushTimer = setTimeout(() => {
		pushTimer = null;
		serial(push).catch((error) => {
			// The playlist may have been deleted elsewhere; look it up again next time.
			playlistId = null;
			console.error('[queue sync] push failed:', error);
		});
	}, PUSH_DEBOUNCE_MS);
}

/** Starts queue sync once per page load. Safe to call repeatedly. */
export function startQueueSync(): void {
	if (started || typeof window === 'undefined') return;
	started = true;

	invidiousAuthStore.subscribe((auth) => {
		playlistId = null;
		const token = auth?.token ?? null;
		if (!token || !isInvidiousSyncActive() || pulledForToken === token) return;
		pulledForToken = token;
		serial(pull).catch((error) => console.error('[queue sync] pull failed:', error));
	});

	videoQueueStore.subscribe(() => {
		if (applyingRemote || !isInvidiousSyncActive() || pulledForToken === null) return;
		schedulePush();
	});
}
