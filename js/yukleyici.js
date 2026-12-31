/**
 * Gercek bayt ilerlemeli varlik yukleyici (fetch + ReadableStream).
 * Dosya boyutlari varlik/boyut.json dosyasindan okunur.
 * Draco'lu ve sikistirmasiz GLB desteklenir.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

/**
 * Ayni anda en fazla sinir adet gorev calistirir (python3 -m http.server'in
 * kucuk dinleme kuyrugunda baglanti sifirlanmasini onler).
 */
async function sinirliParalel(gorevler, sinir = 4) {
	const sonuclar = new Array(gorevler.length);
	let siradaki = 0;
	async function isci() {
		while (siradaki < gorevler.length) {
			const i = siradaki++;
			sonuclar[i] = await gorevler[i]();
		}
	}
	const isciler = Array.from({ length: Math.min(sinir, gorevler.length) }, () => isci());
	await Promise.all(isciler);
	return sonuclar;
}

const ZAMAN_ASIMI_MS = 30000;

/**
 * Tek bir dosyayi ReadableStream ile indirip gercek bayt ilerlemesi bildirir.
 * Dosya basina zamanAsimiMs boyunca hic veri gelmezse AbortController ile keser.
 * @param {string} yol
 * @param {(eklenenBayt:number, toplamBayt?:number)=>void} onParca
 * @param {number} zamanAsimiMs
 * @returns {Promise<ArrayBuffer>}
 */
async function indirBayt(yol, onParca, zamanAsimiMs = ZAMAN_ASIMI_MS) {
	const denetleyici = new AbortController();
	let zamanAsimi = null;
	let sureDoldu = false;
	let reader = null;

	function zamanlayiciYenile() {
		if (zamanAsimi) clearTimeout(zamanAsimi);
		zamanAsimi = setTimeout(() => {
			sureDoldu = true;
			denetleyici.abort();
			if (reader) {
				reader.cancel().catch(() => {});
			}
		}, zamanAsimiMs);
	}

	zamanlayiciYenile();
	try {
		const res = await fetch(yol, { cache: 'default', signal: denetleyici.signal });
		if (!res.ok) {
			throw new Error(`HTTP ${res.status}: ${yol}`);
		}
		zamanlayiciYenile();

		const headerLen = Number(res.headers.get('content-length') || 0);
		if (!res.body || typeof res.body.getReader !== 'function') {
			const buf = await res.arrayBuffer();
			onParca(buf.byteLength, headerLen || buf.byteLength);
			return buf;
		}

		reader = res.body.getReader();
		const parcalar = [];
		let alinan = 0;

		while (true) {
			const { done, value } = await reader.read();
			if (sureDoldu) {
				throw new Error(`Zaman asimi (${Math.round(zamanAsimiMs / 1000)}s): ${yol}`);
			}
			if (done) break;
			if (value && value.byteLength > 0) {
				zamanlayiciYenile();
				parcalar.push(value);
				alinan += value.byteLength;
				onParca(value.byteLength, headerLen);
			}
		}

		const sonuc = new Uint8Array(alinan);
		let konum = 0;
		for (let i = 0; i < parcalar.length; i++) {
			sonuc.set(parcalar[i], konum);
			konum += parcalar[i].byteLength;
		}
		return sonuc.buffer;
	} catch (err) {
		if (reader) {
			reader.cancel().catch(() => {});
		}
		if (sureDoldu) {
			throw new Error(`Zaman asimi (${Math.round(zamanAsimiMs / 1000)}s): ${yol}`);
		}
		throw err;
	} finally {
		if (zamanAsimi) clearTimeout(zamanAsimi);
	}
}

async function indirJson(yol, onParca) {
	const buf = await indirBayt(yol, onParca);
	const metin = new TextDecoder('utf-8').decode(buf);
	return JSON.parse(metin);
}

async function indirResim(yol, onParca) {
	const buf = await indirBayt(yol, onParca);
	const blob = new Blob([buf], { type: 'image/webp' });
	if (typeof createImageBitmap === 'function') {
		return await createImageBitmap(blob);
	}
	return await new Promise((resolve, reject) => {
		const url = URL.createObjectURL(blob);
		const img = new Image();
		img.onload = () => {
			URL.revokeObjectURL(url);
			resolve(img);
		};
		img.onerror = () => {
			URL.revokeObjectURL(url);
			reject(new Error(`Gorsel cozulemedi: ${yol}`));
		};
		img.src = url;
	});
}

function glbCoz(buffer) {
	return new Promise((resolve, reject) => {
		const draco = new DRACOLoader();
		draco.setDecoderPath('./vendor/draco/');
		const loader = new GLTFLoader();
		loader.setDRACOLoader(draco);
		loader.parse(
			buffer,
			'./varlik/',
			(gltf) => {
				draco.dispose();
				resolve(gltf);
			},
			(err) => {
				draco.dispose();
				reject(err instanceof Error ? err : new Error(String(err)));
			}
		);
	});
}

export function kucukEkranMi() {
	return window.innerWidth < 900 || Math.min(window.screen.width, window.screen.height) < 900;
}

/**
 * Yalniz plan.json yukler (WebGL2 yoksa Lista lokali yine calissin diye).
 */
export async function sadecePlanYukle() {
	return await indirJson('varlik/plan.json', () => {});
}

/**
 * Tum 3B ve veri varliklarini gercek bayt ilerlemesiyle yukler.
 * @param {(yuzde:number)=>void} onIlerleme
 */
export async function varliklariYukle(onIlerleme) {
	let boyutlar = {};
	try {
		boyutlar = await indirJson('varlik/boyut.json', () => {});
	} catch (err) {
		console.warn('boyut.json okunamadi, Content-Length kullanilacak:', err);
	}

	const kucuk = kucukEkranMi();
	const lmMimariYol = kucuk ? 'varlik/lm_mimari_2k.webp' : 'varlik/lm_mimari.webp';
	const lmMobilyaYol = kucuk ? 'varlik/lm_mobilya_2k.webp' : 'varlik/lm_mobilya.webp';

	const temelYollar = [
		'varlik/plan.json',
		'varlik/materialy.json',
		'varlik/isik.json',
		'varlik/pietro.glb',
		lmMimariYol,
		lmMobilyaYol,
		'varlik/yansima.webp',
		'varlik/doku/widok.webp',
	];

	// Bilinen toplam boyut (doku dosyalari GLB acilinca eklenecek; oncesinde bilinen doku boyutlari tahmin edilir)
	const dosyaBeklenen = new Map();
	const dosyaIndirilen = new Map();
	for (const y of temelYollar) {
		dosyaBeklenen.set(y, boyutlar[y] || 0);
		dosyaIndirilen.set(y, 0);
	}
	for (const [k, v] of Object.entries(boyutlar)) {
		if (k.startsWith('varlik/doku/') && !dosyaBeklenen.has(k)) {
			dosyaBeklenen.set(k, v);
			dosyaIndirilen.set(k, 0);
		}
	}

	let sonYuzde = 0;
	function ilerlemeBildir() {
		let toplam = 0;
		let inen = 0;
		for (const [k, bek] of dosyaBeklenen) {
			const al = dosyaIndirilen.get(k) || 0;
			toplam += Math.max(bek, al);
			inen += al;
		}
		if (toplam <= 0) return;
		const y = Math.min(99, Math.max(sonYuzde, Math.round((inen / toplam) * 100)));
		sonYuzde = y;
		if (onIlerleme) onIlerleme(y);
	}

	function takipci(yol) {
		return (ek, hdr) => {
			if (hdr && (!dosyaBeklenen.get(yol) || hdr > dosyaBeklenen.get(yol))) {
				dosyaBeklenen.set(yol, hdr);
			}
			dosyaIndirilen.set(yol, (dosyaIndirilen.get(yol) || 0) + ek);
			ilerlemeBildir();
		};
	}

	// Asama 1: temel JSON, GLB, lightmap, yansima ve dis manzara sinirli paralellikte indirilir
	const [
		plan,
		materialy,
		isik,
		glbBuf,
		lmMimariImg,
		lmMobilyaImg,
		yansimaImg,
		widokImg,
	] = await sinirliParalel([
		() => indirJson('varlik/plan.json', takipci('varlik/plan.json')),
		() => indirJson('varlik/materialy.json', takipci('varlik/materialy.json')),
		() => indirJson('varlik/isik.json', takipci('varlik/isik.json')),
		() => indirBayt('varlik/pietro.glb', takipci('varlik/pietro.glb')),
		() => indirResim(lmMimariYol, takipci(lmMimariYol)),
		() => indirResim(lmMobilyaYol, takipci(lmMobilyaYol)),
		() => indirResim('varlik/yansima.webp', takipci('varlik/yansima.webp')),
		() => indirResim('varlik/doku/widok.webp', takipci('varlik/doku/widok.webp')),
	], 4);

	const gltf = await glbCoz(glbBuf);

	// GLB icinde gercekten kullanilan malzemelerin doku yollarini topla
	const kullanilanMalzemeler = new Set();
	gltf.scene.traverse((obj) => {
		if (!obj.isMesh) return;
		const ad = obj.name || (obj.parent && obj.parent.name) || '';
		const parca = ad.split('__');
		if (parca.length >= 2) {
			kullanilanMalzemeler.add(parca.slice(1).join('__'));
		}
	});

	const dokuAdlari = new Set();
	for (const malzAd of kullanilanMalzemeler) {
		const tanim = materialy[malzAd];
		if (!tanim) continue;
		if (tanim.doku) dokuAdlari.add(tanim.doku);
		if (tanim.normal) dokuAdlari.add(tanim.normal);
	}

	// Kullanilmayan doku tahminlerini cikar ki %100'e temiz ulassin
	for (const k of Array.from(dosyaBeklenen.keys())) {
		if (k.startsWith('varlik/doku/') && k !== 'varlik/doku/widok.webp') {
			const ad = k.slice('varlik/doku/'.length, -'.webp'.length);
			if (!dokuAdlari.has(ad)) {
				dosyaBeklenen.delete(k);
				dosyaIndirilen.delete(k);
			}
		}
	}

	// Asama 2: kullanilan dokulari sinirli paralellikte indir
	const dokular = new Map();
	await sinirliParalel(
		Array.from(dokuAdlari).map((ad) => async () => {
			const yol = `varlik/doku/${ad}.webp`;
			if (!dosyaBeklenen.has(yol)) {
				dosyaBeklenen.set(yol, boyutlar[yol] || 0);
				dosyaIndirilen.set(yol, 0);
			}
			const img = await indirResim(yol, takipci(yol));
			dokular.set(ad, img);
		}),
		4
	);

	if (onIlerleme) onIlerleme(100);

	return {
		plan,
		materialy,
		isik,
		gltf,
		lmMimariImg,
		lmMobilyaImg,
		yansimaImg,
		widokImg,
		dokular,
		kucukEkran: kucuk,
	};
}
