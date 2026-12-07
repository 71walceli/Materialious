// Fork: Escape closes the topmost open menu or dialog and does nothing else.
//
// Upstream bound Escape ("close player") to history.back() on the watch page, so pressing it with
// a dialog open (settings, queue, playlists) also left the page. This listener runs in the capture
// phase, before BeerCSS and Mousetrap, closes one menu or dialog, and stops the event there.
import ui from 'beercss';

function closeMenu(menu: HTMLElement): void {
	menu.classList.remove('active');
}

function closeDialog(dialog: HTMLDialogElement): void {
	// BeerCSS-managed dialog: toggle it through BeerCSS so its overlay and state stay consistent.
	if (dialog.id && dialog.classList.contains('active')) {
		ui(`#${CSS.escape(dialog.id)}`);
		return;
	}
	// Native dialog: requestClose() fires "cancel" first, so components can react as on Escape.
	const closable = dialog as HTMLDialogElement & { requestClose?: () => void };
	if (typeof closable.requestClose === 'function') {
		closable.requestClose();
		return;
	}
	if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
	dialog.classList.remove('active');
}

function isShown(element: Element): boolean {
	return (element as HTMLElement).offsetParent !== null || element.getClientRects().length > 0;
}

function onKeydown(event: KeyboardEvent): void {
	if (event.key !== 'Escape' || event.defaultPrevented) return;

	// Menus open on top of dialogs (e.g. the tab menu inside settings), so close them first.
	const menus = [...document.querySelectorAll<HTMLElement>('menu.active')].filter(isShown);
	const dialogs = [
		...document.querySelectorAll<HTMLDialogElement>('dialog[open], dialog.active')
	].filter(isShown);

	const menu = menus.at(-1);
	const dialog = dialogs.at(-1);
	if (!menu && !dialog) return;

	event.preventDefault();
	event.stopImmediatePropagation();
	if (menu) closeMenu(menu);
	else if (dialog) closeDialog(dialog);
}

let installed = false;

export function installEscapeKeyHandler(): void {
	if (installed) return;
	installed = true;
	window.addEventListener('keydown', onKeydown, { capture: true });
}
