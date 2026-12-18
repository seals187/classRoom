import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { CARET_GAP, badgeMinutes, blockKind, padBadges, withoutGaps } from './editor.js';

/** @param {string} html */
function editor(html) {
	const { document } = parseHTML(`<!doctype html><html><body><div id="root">${html}</div></body></html>`);
	return /** @type {HTMLElement} */ (document.getElementById('root'));
}

beforeAll(() => {
	// editor.js prüft Knotenarten über das globale Node (im Browser vorhanden).
	globalThis.Node ??= /** @type {any} */ (parseHTML('<p></p>').Node);
});

describe('padBadges', () => {
	it('setzt hinter ein Badge am Zeilenende einen Platzhalter', () => {
		const root = editor('<p>Lesen <span class="badge time">10 min</span></p>');
		padBadges(root);
		expect(root.innerHTML).toBe(`<p>Lesen <span class="badge time">10 min</span>${CARET_GAP}</p>`);
	});

	it('setzt vor ein Badge am Zeilenanfang einen Platzhalter, sonst nichts doppelt', () => {
		const root = editor('<p><span class="badge profi">Profi</span><span class="badge social">einzeln</span> Text</p>');
		padBadges(root);
		padBadges(root);
		expect(root.innerHTML).toBe(
			`<p>${CARET_GAP}<span class="badge profi">Profi</span>${CARET_GAP}<span class="badge social">einzeln</span> Text</p>`
		);
	});

	it('Platzhalter werden beim Speichern entfernt', () => {
		const root = editor('<p>A <span class="badge time">5 min</span></p>');
		padBadges(root);
		expect(withoutGaps(root.innerHTML)).toBe('<p>A <span class="badge time">5 min</span></p>');
	});
});

describe('blockKind', () => {
	it('erkennt Badges, Kästen, Video und Linie', () => {
		const root = editor(
			'<p><span class="badge time">5 min</span><span class="badge social">Teamarbeit</span></p><div class="box warn"><p>x</p></div><div class="video" data-yt="dQw4w9WgXcQ"></div><hr><p>y</p>'
		);
		expect([...root.querySelectorAll('.badge, .box, .video, hr, p')].map((el) => blockKind(el))).toEqual([
			null,
			'time',
			'social',
			'box',
			null,
			'video',
			'rule',
			null
		]);
	});
});

it('badgeMinutes liest die Minuten aus dem Badge', () => {
	expect(badgeMinutes('25 min')).toBe(25);
	expect(badgeMinutes('?')).toBe(10);
});
