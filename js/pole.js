/**
 * Saf alan hesaplama islevleri (plan.json olculerinden).
 * Koordinat sikistirma ile dikdortgen birlesimi ust uste binenleri iki kez saymaz.
 */
import { METIN } from './dil.js';

const PL_SAYI = new Intl.NumberFormat(METIN.sayiDili, {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

/**
 * Tek odanin alani (m^2).
 * @param {{x0:number, y0:number, x1:number, y1:number}} oda
 * @returns {number}
 */
export function odaAlani(oda) {
	return Math.max(0, oda.x1 - oda.x0) * Math.max(0, oda.y1 - oda.y0);
}

/**
 * Eksenlere paralel dikdortgen listesinin birlesim alani (koordinat sikistirma).
 * @param {Array<[number, number, number, number]>} dikdortgenler
 * @returns {number}
 */
export function birlesimAlani(dikdortgenler) {
	if (!dikdortgenler || dikdortgenler.length === 0) return 0;

	const xsSet = new Set();
	for (let i = 0; i < dikdortgenler.length; i++) {
		const r = dikdortgenler[i];
		if (r[2] > r[0] && r[3] > r[1]) {
			xsSet.add(r[0]);
			xsSet.add(r[2]);
		}
	}
	const xs = Array.from(xsSet).sort((a, b) => a - b);
	if (xs.length < 2) return 0;

	let toplam = 0;
	const araliklar = [];

	for (let i = 0; i < xs.length - 1; i++) {
		const x0 = xs[i];
		const x1 = xs[i + 1];
		const dx = x1 - x0;
		if (dx <= 1e-9) continue;
		const xm = 0.5 * (x0 + x1);

		araliklar.length = 0;
		for (let j = 0; j < dikdortgenler.length; j++) {
			const r = dikdortgenler[j];
			if (r[0] < xm && xm < r[2] && r[3] > r[1]) {
				araliklar.push([r[1], r[3]]);
			}
		}
		if (araliklar.length === 0) continue;

		araliklar.sort((a, b) => a[0] - b[0]);
		let cy0 = araliklar[0][0];
		let cy1 = araliklar[0][1];
		let yUzunluk = 0;
		for (let k = 1; k < araliklar.length; k++) {
			const a = araliklar[k][0];
			const b = araliklar[k][1];
			if (a <= cy1) {
				if (b > cy1) cy1 = b;
			} else {
				yUzunluk += cy1 - cy0;
				cy0 = a;
				cy1 = b;
			}
		}
		yUzunluk += cy1 - cy0;
		toplam += dx * yUzunluk;
	}

	return toplam;
}

/**
 * Kat alani dengesi:
 * X = lokale, Y = ortak odalar + merdiven kovalari + dolasim,
 * Z = duvar, kolon, on cephe seridi (y < 0.35), cam bolme, otwor, winda kabini birlesimi.
 * @param {object} plan
 */
export function katDengesi(plan) {
	const katAlani = plan.kat.w * plan.kat.d;

	const lokalDik = [];
	const ortakDik = [];
	let lokale = 0;
	let ortakOdalar = 0;

	for (const oda of plan.odalar) {
		const alan = odaAlani(oda);
		const r = [oda.x0, oda.y0, oda.x1, oda.y1];
		if (oda.tur === 'lokal') {
			lokale += alan;
			lokalDik.push(r);
		} else {
			ortakOdalar += alan;
			ortakDik.push(r);
		}
	}

	const zDik = [
		...plan.duvarlar,
		...plan.kolonlar,
		[0, 0, plan.kat.w, 0.35],
		plan.otwor,
		plan.winda.kabina,
		...(plan.camlar || []).map((c) => c.rect),
	];

	const tumOdalarDik = [...lokalDik, ...ortakDik];
	const odalarBirlesimi = birlesimAlani(tumOdalarDik);
	const odaVeZBirlesimi = birlesimAlani([...tumOdalarDik, ...zDik]);

	// Oda icinde kalan kolon dilimlerini iki kez saymamak icin yapi alani oda disindaki birlesimdir
	const sciany = Math.max(0, odaVeZBirlesimi - odalarBirlesimi);
	const dolasim = Math.max(0, katAlani - odaVeZBirlesimi);
	const komunikacja = ortakOdalar + dolasim;
	const toplam = lokale + komunikacja + sciany;
	const fark = Math.abs(toplam - katAlani);

	if (fark > 0.05) {
		console.error(
			`Alan dengesi tutmuyor: lokale(${lokale.toFixed(2)}) + komunikacja(${komunikacja.toFixed(2)}) + sciany(${sciany.toFixed(2)}) = ${toplam.toFixed(2)} != ${katAlani.toFixed(2)}`
		);
	}

	return {
		katAlani,
		lokale,
		ortakOdalar,
		dolasim,
		komunikacja,
		sciany,
		toplam,
		fark,
	};
}

/**
 * Bos (wolne) lokal toplami ve sayilari.
 * @param {Array<object>} odalar
 * @param {Map<string, string>|Record<string, string>} durumlar
 */
export function wolneOzeti(odalar, durumlar) {
	let toplamLokal = 0;
	let wolneSayisi = 0;
	let wolneAlani = 0;

	for (const oda of odalar) {
		if (oda.tur !== 'lokal') continue;
		toplamLokal += 1;
		const st = durumlar instanceof Map ? durumlar.get(oda.id) : durumlar[oda.id];
		if ((st ?? oda.status) === 'wolne') {
			wolneSayisi += 1;
			wolneAlani += odaAlani(oda);
		}
	}

	return { toplamLokal, wolneSayisi, wolneAlani };
}

/**
 * Yerel m2 metni (bolunmez bosluk).
 * @param {number} deger
 * @returns {string}
 */
export function formatujM2(deger) {
	return `${PL_SAYI.format(deger)}\u00A0m²`;
}

/**
 * Yerel ondalik sayi (birimsiz).
 * @param {number} deger
 * @returns {string}
 */
export function formatujLiczbe(deger) {
	return PL_SAYI.format(deger);
}
