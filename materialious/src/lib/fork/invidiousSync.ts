// Fork-only helpers shared by the Invidious queue and history sync.
// Kept in src/lib/fork/ so upstream rebases touch as few upstream files as possible.
import { get } from 'svelte/store';
import { invidiousAuthStore } from '#lib/store';
import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';

/** True when the user is signed in with Invidious and Invidious is the data source. */
export function isInvidiousSyncActive(): boolean {
	return !!get(invidiousAuthStore) && !isYTBackend() && !isMaterialiousAccountActive();
}

/** Runs async tasks one at a time, in call order. */
export function createSerialQueue() {
	let tail: Promise<unknown> = Promise.resolve();
	return function run<T>(task: () => Promise<T>): Promise<T> {
		const result = tail.then(task, task);
		tail = result.catch(() => undefined);
		return result;
	};
}

/** Maps items with at most `limit` concurrent calls; keeps input order. */
export async function mapLimited<T, R>(
	items: T[],
	limit: number,
	fn: (item: T) => Promise<R>
): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let next = 0;
	async function worker() {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index]);
		}
	}
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}
