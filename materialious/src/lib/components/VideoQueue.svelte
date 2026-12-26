<script lang="ts">
	import ui from 'beercss';
	import { _ } from '#lib/i18n/index';
	import { playerState, videoQueueStore } from '#lib/store';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolveWatchPath } from '#lib/paths';
	import VideoThumbnail from '#lib/components/thumbnail/VideoThumbnail.svelte';
	import type { VideoBase } from '#lib/api/model';
	import type { QueuedVideo } from '#lib/store';

	const dialogId = 'dialog-video-queue';
	onMount(() => {
		ui(`#${dialogId}`);
	});

	// Fork: the playing video is shown as "Now playing" and cannot be removed from the queue here.
	let nowPlaying = $derived($playerState?.data.video);
	let nowPlayingInQueue = $derived(
		nowPlaying ? $videoQueueStore.some((video) => video.videoId === nowPlaying.videoId) : false
	);
	let isPlaying = $state(false);
	let playedSeconds = $state(0);
	let durationSeconds = $state(0);

	$effect(() => {
		const element = $playerState?.playerElement;
		if (!element) {
			isPlaying = false;
			return;
		}
		const sync = () => {
			isPlaying = !element.paused && !element.ended;
			playedSeconds = element.currentTime;
			durationSeconds = Number.isFinite(element.duration) ? element.duration : 0;
		};
		sync();
		const events = ['play', 'playing', 'pause', 'ended', 'emptied', 'timeupdate', 'durationchange'];
		events.forEach((name) => element.addEventListener(name, sync));
		return () => events.forEach((name) => element.removeEventListener(name, sync));
	});

	function closeQueue() {
		const dialog = document.getElementById(dialogId);
		if (dialog?.classList.contains('active') || dialog?.hasAttribute('open')) ui(`#${dialogId}`);
	}

	function showNowPlaying() {
		const state = $playerState;
		if (!state) return;
		closeQueue();
		goto(resolveWatchPath(state.data.video.videoId, state.data.playlistId ?? undefined));
	}

	function togglePlayback() {
		const element = $playerState?.playerElement;
		if (!element) return;
		if (element.paused || element.ended) element.play();
		else element.pause();
	}

	// Fork: opening another queued video from the list also closes the dialog.
	function onListClick(event: MouseEvent) {
		const link = (event.target as Element | null)?.closest('a[href]');
		if (link?.getAttribute('href')?.match(/\/(watch|tv)\//)) closeQueue();
	}

	function nowPlayingThumbnail(): string {
		if (!nowPlaying) return '';
		return (
			nowPlaying.videoThumbnails.find((thumbnail) => thumbnail.width >= 320)?.url ??
			nowPlaying.videoThumbnails[0]?.url ??
			`https://i.ytimg.com/vi/${nowPlaying.videoId}/hqdefault.jpg`
		);
	}

	function moveVideo(videoId: string, direction: -1 | 1) {
		videoQueueStore.update((queue) => {
			const index = queue.findIndex((video) => video.videoId === videoId);
			const target = index + direction;
			if (index < 0 || target < 0 || target >= queue.length) return queue;
			const reordered = [...queue];
			[reordered[index], reordered[target]] = [reordered[target], reordered[index]];
			return reordered;
		});
	}

	function toThumbnailVideo(video: QueuedVideo): VideoBase {
		return {
			type: 'video',
			videoId: video.videoId,
			title: video.title,
			author: video.author,
			authorId: '',
			lengthSeconds: video.lengthSeconds ?? 0,
			viewCountText: video.viewCountText ?? '',
			videoThumbnails: [
				{
					url: video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
					width: 480,
					height: 360
				}
			]
		};
	}
</script>

<dialog id={dialogId} class="right surface-container queue-dialog">
	<header class="row">
		<h4 class="max">{$_('queue.header')}</h4>
		<button class="circle transparent" data-ui={`#${dialogId}`} aria-label={$_('cancel')}>
			<i>close</i>
		</button>
	</header>
	{#if nowPlaying && !nowPlayingInQueue}
		<article class="queue-row now-playing-row now-playing-standalone no-padding border">
			{@render nowPlayingCard()}
		</article>
	{/if}
	{@render queueItems()}
</dialog>

{#snippet nowPlayingCard()}
	{#if nowPlaying}
		<div class="now-playing">
			<div class="now-playing-media">
				<button
					class="now-playing-thumbnail transparent no-padding no-round"
					title={$_('queue.showNowPlaying')}
					aria-label={$_('queue.showNowPlaying')}
					onclick={showNowPlaying}
				>
					<img src={nowPlayingThumbnail()} alt="" loading="lazy" />
					<span class="now-playing-badge primary">
						<i class="small">equalizer</i>{$_('queue.nowPlaying')}
					</span>
				</button>
				{#if durationSeconds > 0}
					<progress
						class="absolute left bottom now-playing-progress"
						value={playedSeconds}
						max={durationSeconds}
					></progress>
				{/if}
			</div>
			<div class="now-playing-details max">
				<button class="now-playing-title transparent no-padding no-round" onclick={showNowPlaying}>
					{nowPlaying.title}
				</button>
				<p class="now-playing-author">{nowPlaying.author}</p>
			</div>
			<button
				class="circle primary"
				aria-label={isPlaying ? $_('player.controls.pause') : $_('player.controls.play')}
				title={isPlaying ? $_('player.controls.pause') : $_('player.controls.play')}
				onclick={togglePlayback}
			>
				<i>{isPlaying ? 'pause' : 'play_arrow'}</i>
			</button>
		</div>
	{/if}
{/snippet}

{#snippet queueItems()}
	{#if $videoQueueStore.length === 0}
		<p class="queue-empty">{$_('queue.empty')}</p>
	{:else}
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="queue-list" onclickcapture={onListClick}>
			{#each $videoQueueStore as video, index (video.videoId)}
				{@const isNowPlaying = video.videoId === nowPlaying?.videoId}
				<article class="queue-row no-padding border" class:now-playing-row={isNowPlaying}>
					<div class="queue-controls">
						<button
							class="circle transparent"
							disabled={index === 0}
							aria-label={$_('queue.moveUp')}
							title={$_('queue.moveUp')}
							onclick={() => moveVideo(video.videoId, -1)}><i>keyboard_arrow_up</i></button
						>
						<button
							class="circle transparent"
							disabled={index === $videoQueueStore.length - 1}
							aria-label={$_('queue.moveDown')}
							title={$_('queue.moveDown')}
							onclick={() => moveVideo(video.videoId, 1)}><i>keyboard_arrow_down</i></button
						>
					</div>
					{#if isNowPlaying}
						{@render nowPlayingCard()}
					{:else}
						<div class="queue-thumbnail">
							<VideoThumbnail
								video={toThumbnailVideo(video)}
								sideways={true}
								forceSideways={true}
								queueAction="remove"
							/>
						</div>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
{/snippet}

<style>
	.queue-dialog {
		width: min(32rem, calc(100vw - 2rem));
		max-width: 100%;
		padding: 1rem;
		/* Fork: above the mini-player (z-index 99999), which otherwise covers the "Now playing" row. */
		z-index: 100000;
	}

	.queue-dialog header {
		align-items: center;
		margin-bottom: 1rem;
	}

	.queue-dialog h4 {
		margin: 0 0 0.75rem;
	}

	.queue-list {
		display: grid;
		gap: 0.75rem;
	}

	.queue-row {
		display: flex;
		flex-direction: column;
		margin: 0;
		background: var(--surface-container-highest);
	}

	.queue-controls {
		display: flex;
		padding: 0 0.25rem;
		border-bottom: 1px solid var(--outline-variant);
	}

	.queue-thumbnail {
		width: 100%;
		min-width: 0;
		padding-top: 0.5rem;
	}

	.now-playing-standalone {
		margin-bottom: 0.75rem;
	}

	.now-playing-row {
		outline: 2px solid var(--primary);
	}

	.now-playing {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem;
	}

	.now-playing-media {
		position: relative;
		flex: 0 0 auto;
		width: 12.5rem;
		max-width: 45%;
		aspect-ratio: 16 / 9;
		overflow: hidden;
		border-radius: 0.5rem;
	}

	.now-playing-thumbnail {
		position: relative;
		width: 100%;
		height: 100%;
		margin: 0;
	}

	/* BeerCSS sizes images inside buttons as icons; show a full thumbnail instead. */
	.now-playing-thumbnail > img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		border-radius: 0;
		object-fit: cover;
	}

	.now-playing-badge {
		position: absolute;
		left: 0.25rem;
		bottom: 0.5rem;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.1rem 0.4rem;
		border-radius: 0.25rem;
		font-size: 0.75rem;
	}

	.now-playing-progress {
		z-index: 1;
		width: 100%;
	}

	.now-playing-details {
		min-width: 0;
	}

	.now-playing-title {
		display: block;
		width: 100%;
		height: auto;
		margin: 0;
		color: inherit;
		font-weight: 500;
		text-align: left;
		white-space: normal;
	}

	.now-playing-author {
		margin: 0.25rem 0 0;
		opacity: 0.7;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.queue-empty {
		opacity: 0.7;
	}
</style>
