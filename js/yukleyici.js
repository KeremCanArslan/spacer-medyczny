/**
 * Gercek bayt ilerlemeli varlik yukleyici (fetch + ReadableStream).
 * Dosya boyutlari varlik/boyut.json dosyasindan okunur.
 * Draco'lu ve sikistirmasiz GLB desteklenir.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { METIN } from './dil.js';

/**
 * Ayni anda en fazla sinir adet gorev calistirir (python3 -m http.server'in
 * kucuk dinleme kuyrugunda baglanti sifirlanmasini onler).
 * Bir gorev hata verirse onHata cagrilir ve siradan yeni gorev alinmaz.
 */
async function sinirliParalel(gorevler, sinir, onHata) {
	const sonuclar = new Array(gorevler.length);
	let siradaki = 0;
	let durdu = false;
	async function isci() {
		while (!durdu && siradaki < gorevler.length) {
			const i = siradaki++;
			try {
				sonuclar[i] = await gorevler[i]();
			} catch (err) {
				durdu = true;
				onHata();
				throw err;
			}
		}
	}
	const isciler = Array.from({ length: Math.min(sinir, gorevler.length) }, () => isci());
	await Promise.all(isciler);
	return sonuclar;
}

const ZAMAN_ASIMI_MS = 8000;
const DENEME_BEKLEMELERI_MS = [300, 1000];
const BOYUT_BEKLEME_MS = 3000;
// HTTP/2 tek baglantida yavas hatta sira bekleyen dosya, baglanti aktigi halde uzun sure bayt alamaz
const BAGLANTI_SESSIZ_MS = 2000;
const TEKRAR_BAKMA_MS = 1000;
const DOSYA_SESSIZ_SINIRI_MS = 30000;
let sonVeriAni = 0; // herhangi bir dosyadan, performance.now()

/**
 * Tek bir dosyayi indirir, bayt ilerlemesini bildirir ve gecici ag hatalarini yineler.
 * @param {string} yol
 * @param {(eklenenBayt:number, toplamBayt?:number)=>void} onParca
 * @param {AbortSignal} [turSinyali] duserse indirme kesilir, yeniden denenmez
 * @returns {Promise<ArrayBuffer>}
 */
async function indirBayt(yol, onParca, turSinyali) {
	for (let deneme = 0; ; deneme++) {
		if (turSinyali && turSinyali.aborted) throw turSinyali.reason;
		const denetleyici = new AbortController();
		const denemeyiKes = () => denetleyici.abort();
		let zamanAsimi = null;
		let zamanAsimiHatasi = null;
		let sessizlikBasi = 0;
		let okuyucu = null;
		let alinan = 0;
		let tekrarDene = true;
		let hata;

		function sessizligiDenetle() {
			const simdi = performance.now();
			const sessiz = simdi - sessizlikBasi;
			if (sessiz < DOSYA_SESSIZ_SINIRI_MS && simdi - sonVeriAni < BAGLANTI_SESSIZ_MS) {
				zamanAsimi = setTimeout(sessizligiDenetle, TEKRAR_BAKMA_MS);
				return;
			}
			zamanAsimiHatasi = new Error(`Zaman asimi (${Math.round(sessiz / 1000)}s): ${yol}`);
			denetleyici.abort();
		}

		function zamanlayiciYenile() {
			clearTimeout(zamanAsimi);
			sessizlikBasi = performance.now();
			zamanAsimi = setTimeout(sessizligiDenetle, ZAMAN_ASIMI_MS);
		}

		zamanlayiciYenile();
		if (turSinyali) turSinyali.addEventListener('abort', denemeyiKes);
		try {
			const cache = deneme === 0 ? 'default' : 'reload';
			const res = await fetch(yol, { cache, signal: denetleyici.signal });
			if (zamanAsimiHatasi) throw zamanAsimiHatasi;
			tekrarDene = false;
			if (!res.ok) {
				tekrarDene = res.status >= 500 && res.status < 600;
				throw new Error(`HTTP ${res.status}: ${yol}`);
			}
			zamanlayiciYenile();

			const headerLen = Number(res.headers.get('content-length') || 0);
			if (!res.body || typeof res.body.getReader !== 'function') {
				tekrarDene = true;
				const buf = await res.arrayBuffer();
				if (zamanAsimiHatasi) throw zamanAsimiHatasi;
				tekrarDene = false;
				sonVeriAni = performance.now();
				onParca(buf.byteLength, headerLen || buf.byteLength);
				return buf;
			}

			okuyucu = res.body.getReader();
			const parcalar = [];
			while (true) {
				tekrarDene = true;
				const { done, value } = await okuyucu.read();
				if (zamanAsimiHatasi) throw zamanAsimiHatasi;
				tekrarDene = false;
				if (done) break;
				if (value && value.byteLength > 0) {
					zamanlayiciYenile();
					sonVeriAni = performance.now();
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
			hata = zamanAsimiHatasi || err;
			denetleyici.abort();
			if (turSinyali && turSinyali.aborted) throw hata;
			if (!tekrarDene || deneme >= DENEME_BEKLEMELERI_MS.length) throw hata;
		} finally {
			clearTimeout(zamanAsimi);
			if (okuyucu) okuyucu.releaseLock();
			if (turSinyali) turSinyali.removeEventListener('abort', denemeyiKes);
		}

		if (alinan > 0) onParca(-alinan);
		console.warn(`${yol} yeniden indirilecek (${deneme + 2}. deneme): ${hata}`);
		await new Promise((resolve) => setTimeout(resolve, DENEME_BEKLEMELERI_MS[deneme]));
	}
}

async function indirJson(yol, onParca, turSinyali) {
	const buf = await indirBayt(yol, onParca, turSinyali);
	const metin = new TextDecoder('utf-8').decode(buf);
	return JSON.parse(metin);
}

async function indirResim(yol, onParca, turSinyali) {
	const buf = await indirBayt(yol, onParca, turSinyali);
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
	const turDenetleyici = new AbortController();
	const turSinyali = turDenetleyici.signal;
	let boyutlar = {};
	let boyutZamanAsimi;
	try {
		boyutlar = await Promise.race([
			indirJson('varlik/boyut.json', () => {}, turSinyali),
			new Promise((_, reject) => {
				boyutZamanAsimi = setTimeout(() => reject(new Error('Zaman asimi (3s)')), BOYUT_BEKLEME_MS);
			}),
		]);
	} catch (err) {
		console.warn('boyut.json okunamadi, Content-Length kullanilacak:', err);
	} finally {
		clearTimeout(boyutZamanAsimi);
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
	// Kesin hatada turun suren istekleri kesilir, cubuk artik oynamaz
	function turuKapat() {
		turDenetleyici.abort();
	}
	function ilerlemeBildir() {
		if (turSinyali.aborted) return;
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
		() => indirJson('varlik/plan.json', takipci('varlik/plan.json'), turSinyali),
		() => indirJson('varlik/materialy.json', takipci('varlik/materialy.json'), turSinyali),
		() => indirJson('varlik/isik.json', takipci('varlik/isik.json'), turSinyali),
		() => indirBayt('varlik/pietro.glb', takipci('varlik/pietro.glb'), turSinyali),
		() => indirResim(lmMimariYol, takipci(lmMimariYol), turSinyali),
		() => indirResim(lmMobilyaYol, takipci(lmMobilyaYol), turSinyali),
		() => indirResim('varlik/yansima.webp', takipci('varlik/yansima.webp'), turSinyali),
		() => indirResim('varlik/doku/widok.webp', takipci('varlik/doku/widok.webp'), turSinyali),
	], 4, turuKapat);

	const gltf = await glbCoz(glbBuf).catch((err) => {
		turuKapat();
		throw err;
	});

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

	const dokuGirdileri = Array.from(dokuAdlari, (ad) => [
		ad,
		`varlik/doku/${ad === 'tabliczki' ? METIN.tabelaDokusu : ad}.webp`,
	]);
	const dokuYollari = new Set(dokuGirdileri.map(([, yol]) => yol));

	// Kullanilmayan doku tahminlerini cikar ki %100'e temiz ulassin
	for (const k of Array.from(dosyaBeklenen.keys())) {
		if (k.startsWith('varlik/doku/') && k !== 'varlik/doku/widok.webp') {
			if (!dokuYollari.has(k)) {
				dosyaBeklenen.delete(k);
				dosyaIndirilen.delete(k);
			}
		}
	}

	// Asama 2: kullanilan dokulari sinirli paralellikte indir
	const dokular = new Map();
	await sinirliParalel(
		dokuGirdileri.map(([ad, yol]) => async () => {
			if (!dosyaBeklenen.has(yol)) {
				dosyaBeklenen.set(yol, boyutlar[yol] || 0);
				dosyaIndirilen.set(yol, 0);
			}
			const img = await indirResim(yol, takipci(yol), turSinyali);
			dokular.set(ad, img);
		}),
		4,
		turuKapat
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
