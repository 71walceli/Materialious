// Fork-only entry point, called once from the app layout.
import { invidiousAuthStore } from '#lib/store';
import { localDb } from '#lib/dexie';
import { isInvidiousSyncActive } from './invidiousSync';
import { pushLocalOnlyHistory, resetInvidiousHistoryCache } from './invidiousHistory';
import { startQueueSync } from './queueSync';
import { installEscapeKeyHandler } from './escapeKey';

let started = false;
let historyPushedForToken: string | null = null;

export function startForkSync(): void {
	if (started || typeof window === 'undefined') return;
	started = true;

	installEscapeKeyHandler();
	startQueueSync();

	invidiousAuthStore.subscribe((auth) => {
		resetInvidiousHistoryCache();
		const token = auth?.token ?? null;
		if (!token || !isInvidiousSyncActive() || historyPushedForToken === token) return;
		historyPushedForToken = token;
		// One-off: videos watched in this browser while not synced get added to Invidious.
		localDb.watchHistory
			.toArray()
			.then((local) => pushLocalOnlyHistory(local))
			.then((count) => {
				if (count > 0) console.info(`[history sync] added ${count} local videos to Invidious`);
			})
			.catch((error) => console.error('[history sync] local push failed:', error));
	});
}
