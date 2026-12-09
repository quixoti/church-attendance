const openStack: Array<symbol> = [];
let previousBodyOverflow: string | null = null;

export function pushDialog(token: symbol): void {
	if (openStack.length === 0 && typeof document !== 'undefined') {
		previousBodyOverflow = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
	}
	if (!openStack.includes(token)) {
		openStack.push(token);
	}
}

export function popDialog(token: symbol): void {
	const idx = openStack.indexOf(token);
	if (idx !== -1) {openStack.splice(idx, 1);}
	if (openStack.length === 0 && typeof document !== 'undefined') {
		document.body.style.overflow = previousBodyOverflow ?? '';
		previousBodyOverflow = null;
	}
}

export function isTopDialog(token: symbol): boolean {
	return openStack.at(-1) === token;
}
