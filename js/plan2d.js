/**
 * Spacer sag ust kucuk kat plani (SVG, plan.json'dan):
 * Duvarlar, durum renkli odalar, "buradasin" noktasi + bakis yonu,
 * odaya basinca yumusak gecis, telefonda kucuk baslar / dokununca buyur.
 */
import { DURUM_RENK } from './sahne.js';
import { METIN } from './dil.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) {
		el.setAttribute(k, String(v));
	}
	return el;
}

/**
 * Odalarin disindaki acik alanlar icin bolge etiketi:
 * resepcja / bekleme bolgesi ile yuruyen merdiven cevresi "Hol główny",
 * kuzeydeki arka koridor ve yan koridorlar "Korytarz".
 */
function bosAlanEtiketiKur(plan) {
	const [ox0, , ox1, oy1] = plan.otwor;
	const kuzeyDuvarY = plan.winda.kapi[1];
	const guneyIcY = plan.kat.wnetrze[1];
	const holSolX = Math.max(
		...plan.odalar.filter((o) => o.x1 < ox0 && o.y0 < oy1).map((o) => o.x1)
	);
	const holUstY = Math.max(
		...plan.odalar.filter((o) => o.y1 < kuzeyDuvarY).map((o) => o.y1)
	);
	const resepcjaUstY = Math.min(
		...plan.odalar.filter((o) => o.y0 > guneyIcY && o.y0 < holUstY).map((o) => o.y0)
	);
	const resepcjaSagX = Math.min(
		...plan.odalar.filter((o) => o.y0 <= guneyIcY + 0.01 && o.x0 > ox1).map((o) => o.x0)
	);
	const ortaSagX = Math.min(
		...plan.odalar
			.filter((o) => o.x0 > ox1 && o.x0 < resepcjaSagX && Math.abs(o.y0 - resepcjaUstY) < 0.1)
			.map((o) => o.x0)
	);

	return function bosAlanEtiketi(x, y) {
		if (y < 0 || y > holUstY) return METIN.koridor;
		if (y < resepcjaUstY) {
			return x >= holSolX && x <= resepcjaSagX ? METIN.hol : METIN.koridor;
		}
		return x >= holSolX && x <= ortaSagX ? METIN.hol : METIN.koridor;
	};
}

/**
 * Kucuk kat plani bileseni.
 */
export function plan2dKur({ kapsayici, plan, durumGetir, onOdaSec, onNoktaSec }) {
	const katW = plan.kat.w;
	const katD = plan.kat.d;
	const bosAlanEtiketi = bosAlanEtiketiKur(plan);

	kapsayici.textContent = '';

	const ustSatir = document.createElement('div');
	ustSatir.className = 'plan2d-ust';

	const odaEtiketi = document.createElement('span');
	odaEtiketi.className = 'plan2d-oda-adi';
	odaEtiketi.textContent = bosAlanEtiketi(plan.start.x, plan.start.y);

	const buyutDugme = document.createElement('button');
	buyutDugme.type = 'button';
	buyutDugme.className = 'plan2d-ac-dugme';
	buyutDugme.setAttribute('aria-expanded', 'true');
	buyutDugme.setAttribute('aria-label', METIN.planiKucult);
	buyutDugme.textContent = METIN.kapat;
	buyutDugme.hidden = true;

	ustSatir.append(odaEtiketi, buyutDugme);

	const svgKutu = document.createElement('div');
	svgKutu.className = 'plan2d-svg-kutu';

	// plan.y = 0 (on cephe) altta, plan.y = 28 (arka duvar) ustte gorunsun -> svgY = katD - planY
	const svg = svgEl('svg', {
		viewBox: `0 0 ${katW} ${katD}`,
		class: 'plan2d-svg',
		role: 'group',
		'aria-label': METIN.kucukPlan,
	});

	// Zemin
	svg.appendChild(
		svgEl('rect', {
			x: 0,
			y: 0,
			width: katW,
			height: katD,
			fill: '#f6f3ec',
		})
	);

	// Odalar (tiklanabilir)
	const odaOgeleri = new Map();
	const odaGrubu = svgEl('g', { class: 'plan2d-odalar' });
	for (const oda of plan.odalar) {
		const lokalMi = oda.tur === 'lokal';
		const st = lokalMi ? durumGetir(oda.id) : null;
		const dolgu = lokalMi ? DURUM_RENK[st] || DURUM_RENK.wolne : '#e1dcd1';
		const op = lokalMi ? '0.45' : '0.85';

		const g = svgEl('g', {
			class: 'plan2d-oda',
			tabindex: '0',
			role: 'button',
			'aria-label': oda.nr ? `${oda.nr} ${oda.nazwa}` : oda.nazwa,
		});
		const rect = svgEl('rect', {
			x: oda.x0,
			y: katD - oda.y1,
			width: oda.x1 - oda.x0,
			height: oda.y1 - oda.y0,
			fill: dolgu,
			'fill-opacity': op,
		});
		g.appendChild(rect);

		const title = svgEl('title');
		title.textContent = oda.nr ? `${oda.nr} ${oda.nazwa}` : oda.nazwa;
		g.appendChild(title);

		g.addEventListener('keydown', (ev) => {
			if (ev.key === 'Enter' || ev.key === ' ') {
				ev.preventDefault();
				ev.stopPropagation();
				if (onOdaSec(oda) && window.innerWidth < 768) genislet(false);
			}
		});

		odaGrubu.appendChild(g);
		odaOgeleri.set(oda.id, { g, rect, oda });
	}
	svg.appendChild(odaGrubu);

	// Otwor ve winda
	const [ox0, oy0, ox1, oy1] = plan.otwor;
	svg.appendChild(
		svgEl('rect', {
			x: ox0,
			y: katD - oy1,
			width: ox1 - ox0,
			height: oy1 - oy0,
			fill: '#d2cdc2',
			stroke: '#7e8883',
			'stroke-width': 0.16,
		})
	);
	const wk = plan.winda.kabina;
	svg.appendChild(
		svgEl('rect', {
			x: wk[0],
			y: katD - wk[3],
			width: wk[2] - wk[0],
			height: wk[3] - wk[1],
			fill: '#cfc9be',
			stroke: '#52615a',
			'stroke-width': 0.16,
		})
	);

	// Duvarlar ve kolonlar
	const duvarGrubu = svgEl('g', { fill: '#22302a', 'pointer-events': 'none' });
	for (const d of plan.duvarlar) {
		duvarGrubu.appendChild(
			svgEl('rect', {
				x: d[0],
				y: katD - d[3],
				width: d[2] - d[0],
				height: d[3] - d[1],
			})
		);
	}
	for (const k of plan.kolonlar) {
		duvarGrubu.appendChild(
			svgEl('rect', {
				x: k[0],
				y: katD - k[3],
				width: k[2] - k[0],
				height: k[3] - k[1],
			})
		);
	}
	svg.appendChild(duvarGrubu);

	// On cephe cam cizgisi
	const camGrubu = svgEl('g', { fill: '#6f8a72', 'pointer-events': 'none' });
	for (const c of plan.camlar) {
		const r = c.rect;
		camGrubu.appendChild(
			svgEl('rect', {
				x: r[0],
				y: katD - r[3],
				width: Math.max(0.14, r[2] - r[0]),
				height: Math.max(0.14, r[3] - r[1]),
			})
		);
	}
	svg.appendChild(camGrubu);

	// Oyuncu noktasi ve bakis konisi
	const oyuncuG = svgEl('g', { 'pointer-events': 'none' });
	const koni = svgEl('path', {
		d: 'M 0 0 L -1.8 -3.4 A 3.8 3.8 0 0 1 1.8 -3.4 Z',
		fill: '#22302a',
		'fill-opacity': '0.24',
	});
	const nokta = svgEl('circle', {
		cx: 0,
		cy: 0,
		r: 0.72,
		fill: '#22302a',
		stroke: '#f6f3ec',
		'stroke-width': 0.28,
	});
	oyuncuG.append(koni, nokta);
	svg.appendChild(oyuncuG);

	svgKutu.appendChild(svg);
	kapsayici.append(ustSatir, svgKutu);

	function erisilebilirlikGuncelle() {
		const mobil = window.innerWidth < 768;
		if (!mobil && kapsayici.classList.contains('genis')) {
			kapsayici.classList.remove('genis');
		}
		const genis = kapsayici.classList.contains('genis');
		const kucukMobil = mobil && !genis;

		if (kucukMobil) {
			svgKutu.setAttribute('role', 'button');
			svgKutu.setAttribute('tabindex', '0');
			svgKutu.setAttribute('aria-label', METIN.planiBuyut);
			svgKutu.setAttribute('aria-expanded', 'false');
			svg.setAttribute('aria-hidden', 'true');
			for (const item of odaOgeleri.values()) {
				item.g.removeAttribute('tabindex');
			}
			buyutDugme.hidden = true;
		} else {
			svgKutu.removeAttribute('role');
			svgKutu.removeAttribute('tabindex');
			svgKutu.removeAttribute('aria-label');
			svgKutu.removeAttribute('aria-expanded');
			svg.removeAttribute('aria-hidden');
			for (const item of odaOgeleri.values()) {
				item.g.setAttribute('tabindex', '0');
			}
			buyutDugme.hidden = !(mobil && genis);
			buyutDugme.setAttribute('aria-expanded', genis ? 'true' : 'false');
		}
	}

	function genislet(acik) {
		const hedef = window.innerWidth < 768 ? Boolean(acik) : false;
		kapsayici.classList.toggle('genis', hedef);
		erisilebilirlikGuncelle();
	}

	buyutDugme.addEventListener('click', () => {
		const yeni = !kapsayici.classList.contains('genis');
		genislet(yeni);
		if (!yeni && window.innerWidth < 768) {
			svgKutu.focus();
		}
	});

	let dokunmaBaslangici = null;
	let dokunmaSonu = null;

	function suruklendiMi(ev) {
		return Math.hypot(ev.clientX - dokunmaBaslangici.clientX, ev.clientY - dokunmaBaslangici.clientY) > 6;
	}

	// Kutu disina konan ikinci parmak da bekleyen dokunusu iptal eder.
	window.addEventListener('pointerdown', (ev) => {
		dokunmaSonu = null;
		dokunmaBaslangici = ev.pointerType === 'touch' && ev.isPrimary && svgKutu.contains(ev.target) ? ev : null;
	}, true);
	svgKutu.addEventListener('pointermove', (ev) => {
		if (dokunmaBaslangici?.pointerId === ev.pointerId && suruklendiMi(ev)) dokunmaBaslangici = null;
	});
	svgKutu.addEventListener('pointerup', (ev) => {
		if (dokunmaBaslangici?.pointerId !== ev.pointerId) return;
		if (!suruklendiMi(ev)) dokunmaSonu = ev;
		dokunmaBaslangici = null;
	});
	svgKutu.addEventListener('pointercancel', () => {
		dokunmaBaslangici = null;
		dokunmaSonu = null;
	});

	// WebKit dokunma click'ini fare olarak iletebilir; pointerup ham konumu verir.
	svgKutu.addEventListener('click', (ev) => {
		let ham = null;
		if (ev.isTrusted && dokunmaSonu) {
			const sure = ev.timeStamp - dokunmaSonu.timeStamp;
			if (sure >= 0 && sure <= 1000) ham = dokunmaSonu;
			dokunmaSonu = null;
		}
		if (!ham && ev.isTrusted && ev.pointerType === 'touch') return;
		const mobil = window.innerWidth < 768;
		const buyut = mobil && !kapsayici.classList.contains('genis');
		if (buyut && !ham) {
			genislet(true);
			return;
		}
		const { clientX, clientY } = ham ?? ev;
		if (!svg.contains(ham ? document.elementFromPoint(clientX, clientY) : ev.target)) return;
		const matris = svg.getScreenCTM();
		if (!matris) return;
		const nokta = svg.createSVGPoint();
		nokta.x = clientX;
		nokta.y = clientY;
		const yerel = nokta.matrixTransform(matris.inverse());
		if (ham && (yerel.x < 0 || yerel.x > katW || yerel.y < 0 || yerel.y > katD)) return;
		if (buyut) genislet(true);
		else if (onNoktaSec(yerel.x, katD - yerel.y) && mobil) genislet(false);
	});
	svgKutu.addEventListener('keydown', (ev) => {
		if (window.innerWidth < 768 && !kapsayici.classList.contains('genis')) {
			if (ev.key === 'Enter' || ev.key === ' ') {
				ev.preventDefault();
				genislet(true);
				buyutDugme.focus();
			}
		}
	});

	erisilebilirlikGuncelle();

	function konumGuncelle({ x, y, yaw, oda }) {
		const sx = x;
		const sy = katD - y;
		// yaw=0 => -Z => plan +y => SVG yukari (-y). Koni varsayilan -y'ye bakiyor.
		// Three.js +yaw sola (saat yonu tersine) dondurur => SVG'de -yaw derece!
		const deg = (-yaw * 180) / Math.PI;
		oyuncuG.setAttribute('transform', `translate(${sx.toFixed(2)} ${sy.toFixed(2)}) rotate(${deg.toFixed(1)})`);

		odaEtiketi.textContent = oda
			? (oda.nr ? `${oda.nr} ${oda.nazwa}` : oda.nazwa)
			: bosAlanEtiketi(x, y);

		for (const [id, item] of odaOgeleri) {
			item.g.classList.toggle('aktif', Boolean(oda && oda.id === id));
		}
	}

	function durumGuncelle(odaId, yeniDurum) {
		const item = odaOgeleri.get(odaId);
		if (!item || item.oda.tur !== 'lokal') return;
		item.rect.setAttribute('fill', DURUM_RENK[yeniDurum] || DURUM_RENK.wolne);
	}

	return {
		konumGuncelle,
		durumGuncelle,
		genislet,
		boyutGuncelle: erisilebilirlikGuncelle,
	};
}
