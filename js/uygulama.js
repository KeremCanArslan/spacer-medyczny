/**
 * Ana uygulama girisi: durum yonetimi, gorunum gecisleri (Rzut 3D / Spacer / Lista lokali),
 * yumusak kamera + duvar yukselme gecisi, oda baglantisi (#link), localStorage ve ?deneme kancasi.
 */
import * as THREE from 'three';
import { varliklariYukle, sadecePlanYukle } from './yukleyici.js';
import { sahneKur } from './sahne.js';
import { rzutKur } from './rzut.js';
import { spacerKur } from './spacer.js';
import { plan2dKur } from './plan2d.js';
import { kolizjeKur, GOZ_YUKSEKLIGI } from './kolizje.js';
import { odaAlani, katDengesi, wolneOzeti, formatujM2, formatujLiczbe } from './pole.js';

const DEPO_ANAHTAR = 'spacer_medyczny_statusy_v1';
const DURUM_SIRASI = ['wolne', 'rezerwacja', 'wynajęte'];
const DURUM_SINIF = {
	wolne: 'durum-wolne',
	rezerwacja: 'durum-rezerwacja',
	'wynajęte': 'durum-wynajete',
};

const el = {
	canvas: document.getElementById('scena'),
	etiketKatmani: document.getElementById('etiket-katmani'),
	webglUyari: document.getElementById('webgl-uyari'),
	btnRzut: document.getElementById('btn-rzut'),
	btnSpacer: document.getElementById('btn-spacer'),
	btnLista: document.getElementById('btn-lista'),
	plan2d: document.getElementById('plan2d'),
	karta: document.getElementById('karta-pokoju'),
	kartaNr: document.getElementById('karta-nr'),
	kartaAd: document.getElementById('karta-ad'),
	kartaM2: document.getElementById('karta-m2'),
	kartaDurumSatir: document.getElementById('karta-durum-satir'),
	kartaDurum: document.getElementById('karta-durum'),
	kartaEylemler: document.querySelector('.karta-eylemler'),
	kartaWejdz: document.getElementById('karta-wejdz'),
	kartaKopiuj: document.getElementById('karta-kopiuj'),
	kartaKapat: document.getElementById('karta-kapat'),
	kartaZapas: document.getElementById('karta-zapas'),
	linkZapasowy: document.getElementById('link-zapasowy'),
	kartaBildirim: document.getElementById('karta-bildirim'),
	panelListy: document.getElementById('panel-listy'),
	listeWolnaM2: document.getElementById('liste-wolna-m2'),
	listeWolneSayisi: document.getElementById('liste-wolne-sayisi'),
	suzgecHepsi: document.getElementById('suzgec-hepsi'),
	suzgecWolne: document.getElementById('suzgec-wolne'),
	btnSifirla: document.getElementById('btn-sifirla'),
	listeSatirlar: document.getElementById('liste-satirlar'),
	listeGovde: document.querySelector('.liste-govde'),
	dengeMetni: document.getElementById('denge-metni'),
	wskazowka: document.getElementById('wskazowka'),
	stopka: document.getElementById('stopka'),
	ekranLadowania: document.getElementById('ekran-ladowania'),
	yuklemeYazi: document.getElementById('yukleme-yazi'),
	yuklemeCubuk: document.getElementById('yukleme-cubuk'),
	yuklemeDolgu: document.getElementById('yukleme-dolgu'),
	ekranBledu: document.getElementById('ekran-bledu'),
	hataBaslik: document.getElementById('hata-baslik'),
	hataMetin: document.getElementById('hata-metin'),
	hataYenile: document.getElementById('hata-yenile'),
};

function hareketAzaltMi() {
	return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function dokunmatikMi() {
	return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
}

function easeInOutCubic(t) {
	return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function temelUrl() {
	return `${window.location.origin}${window.location.pathname}`;
}

function hashOdaOku(plan) {
	const ham = window.location.hash ? window.location.hash.slice(1) : '';
	if (!ham) return null;
	let cozulmus = '';
	try {
		cozulmus = decodeURIComponent(ham).trim().toLowerCase();
	} catch (err) {
		console.warn('Nieprawidłowy fragment adresu:', err);
		return null;
	}
	if (!cozulmus) return null;
	return plan.odalar.find((o) => o.link && o.link.toLowerCase() === cozulmus) || null;
}

function ilerlemeGuncelle(yuzde) {
	const y = Math.max(0, Math.min(100, Math.round(yuzde)));
	el.yuklemeYazi.textContent = `Wczytywanie piętra… ${y}%`;
	el.yuklemeCubuk.setAttribute('aria-valuenow', String(y));
	el.yuklemeDolgu.style.width = `${y}%`;
}

function hataGoster(baslik, metin, butonYazi, onTikla) {
	el.ekranLadowania.hidden = true;
	el.hataBaslik.textContent = baslik;
	el.hataMetin.textContent = metin;
	el.hataYenile.textContent = butonYazi;
	el.hataYenile.onclick = onTikla;
	el.ekranBledu.hidden = false;
}

function durumSpanOlustur(durum) {
	const parca = document.createDocumentFragment();
	const nokta = document.createElement('span');
	nokta.className = 'durum-nokta';
	nokta.setAttribute('aria-hidden', 'true');
	const yazi = document.createElement('span');
	yazi.textContent = durum;
	parca.append(nokta, yazi);
	return parca;
}

async function baslat() {
	el.ekranBledu.hidden = true;
	el.ekranLadowania.hidden = false;
	ilerlemeGuncelle(0);

	// WebGL2 denetimi (ayri gecici tuvalde yapilir ki ana tuvalin antialias/alpha ayarlari bozulmasin)
	const testTuval = document.createElement('canvas');
	const testGl = testTuval.getContext('webgl2');
	const webgl2Var = Boolean(testGl);
	if (testGl) {
		const ext = testGl.getExtension('WEBGL_lose_context');
		if (ext) ext.loseContext();
	}

	let varliklar = null;
	let plan = null;
	let sahne = null;

	try {
		if (webgl2Var) {
			varliklar = await varliklariYukle(ilerlemeGuncelle);
			plan = varliklar.plan;
			sahne = await sahneKur({
				canvas: el.canvas,
				varliklar,
				onBaglamKaybi: () => {
					hataGoster(
						'Utracono kontekst 3D',
						'Połączenie z grafiką 3D zostało przerwane. Odśwież widok, aby kontynuować.',
						'Odśwież stronę',
						() => window.location.reload()
					);
				},
			});
		} else {
			plan = await sadecePlanYukle();
			ilerlemeGuncelle(100);
		}
	} catch (err) {
		console.error('Model yukleme hatasi:', err);
		if (err && err.message === 'WEBGL2_YOK') {
			try {
				plan = await sadecePlanYukle();
			} catch (planErr) {
				console.error('Plan yukleme hatasi:', planErr);
				hataGoster(
					'Błąd wczytywania',
					'Nie udało się wczytać modelu. Sprawdź połączenie i spróbuj ponownie.',
					'Spróbuj ponownie',
					() => baslat()
				);
				return;
			}
		} else {
			hataGoster(
				'Błąd wczytywania',
				'Nie udało się wczytać modelu. Sprawdź połączenie i spróbuj ponownie.',
				'Spróbuj ponownie',
				() => baslat()
			);
			return;
		}
	}

	const kolizje = kolizjeKur(plan);
	const alanDengesi = katDengesi(plan);

	// Durum deposu (localStorage guvenli okuma/yazma)
	const durumlar = new Map();
	for (const oda of plan.odalar) {
		if (oda.tur === 'lokal') {
			durumlar.set(oda.id, oda.status || 'wolne');
		}
	}

	function depodanOku() {
		try {
			const ham = window.localStorage.getItem(DEPO_ANAHTAR);
			if (!ham) return;
			const kayitli = JSON.parse(ham);
			if (!kayitli || typeof kayitli !== 'object') return;
			for (const [id, st] of Object.entries(kayitli)) {
				if (durumlar.has(id) && DURUM_SIRASI.includes(st)) {
					durumlar.set(id, st);
				}
			}
		} catch (err) {
			console.warn('localStorage okunamadi, oturum ici durum kullanilacak:', err);
		}
	}

	function depoyaYaz() {
		try {
			const obj = {};
			for (const [id, st] of durumlar) {
				obj[id] = st;
			}
			window.localStorage.setItem(DEPO_ANAHTAR, JSON.stringify(obj));
		} catch (err) {
			console.warn('localStorage yazilamadi, oturum ici durum kullanilacak:', err);
		}
	}

	depodanOku();

	function durumGetir(odaId) {
		return durumlar.get(odaId) || 'wolne';
	}

	// Uygulama durumu
	let aktifMod = webgl2Var ? 'rzut' : 'lista';
	let aktifOdaLink = null;
	let geriHedefi = null;
	let geriZamanlayici = null;
	let gecikenGeri = false;
	let spacerTabanAdresi = null;
	let gecmisEklemeBasarisiz = false;
	let seciliOda = null;
	let suzgec = 'wszystkie';
	const listeKaydiranlar = [el.listeSatirlar, el.listeGovde, el.panelListy];
	let listeKaydirma = listeKaydiranlar.map(() => 0);
	let yardimGosterildi = false;
	let yardimZamanlayici = null;
	let kopyaZamanlayici = null;
	let gecisAnim = null;
	let sonKareZamani = performance.now();
	let kareSayaci = 0;
	let fpsOrtalama = 60;
	let fpsPencereBas = performance.now();

	// 3B denetleyicileri (WebGL2 varsa)
	let rzut = null;
	let spacer = null;
	let plan2d = null;

	if (sahne) {
		// Kayitli localStorage durumlarini 3B ortulere yansit
		for (const [id, st] of durumlar) {
			sahne.odaDurumAyarla(id, st);
		}

		rzut = rzutKur({
			sahne,
			plan,
			canvas: el.canvas,
			etiketKatmani: el.etiketKatmani,
			durumGetir,
			onOdaTikla: (oda) => kartAc(oda),
			onBosTikla: () => kartKapat(),
		});

		spacer = spacerKur({
			sahne,
			plan,
			kolizje,
			canvas: el.canvas,
			hareketAzaltMi,
			onKonumDegisti: (bilgi) => {
				if (plan2d) plan2d.konumGuncelle(bilgi);
			},
			onIlkHareket: () => {
				yardimKapat(true);
			},
		});

		plan2d = plan2dKur({
			kapsayici: el.plan2d,
			plan,
			durumGetir,
			onOdaSec: (oda) => spaceraGec(oda, true),
			onNoktaSec: planNoktasiSec,
		});
	} else {
		el.webglUyari.hidden = false;
		el.btnRzut.disabled = true;
		el.btnSpacer.disabled = true;
	}

	// Kart yonetimi
	function kartDurumGuncelle() {
		if (!seciliOda || seciliOda.tur !== 'lokal') return;
		const st = durumGetir(seciliOda.id);
		el.kartaDurum.className = `durum-etiket ${DURUM_SINIF[st] || 'durum-wolne'}`;
		el.kartaDurum.textContent = '';
		el.kartaDurum.appendChild(durumSpanOlustur(st));
	}

	function kartAc(oda) {
		seciliOda = oda;
		if (sahne) sahne.secimAyarla(oda.id);
		const lokalMi = oda.tur === 'lokal';
		el.kartaNr.textContent = oda.nr ? `${lokalMi ? 'Lokal' : 'Pomieszczenie'} ${oda.nr}` : '';
		el.kartaNr.hidden = !oda.nr;
		el.kartaAd.textContent = oda.nazwa;
		el.kartaM2.textContent = formatujM2(odaAlani(oda));

		el.kartaDurumSatir.hidden = !lokalMi;
		el.kartaKopiuj.hidden = !lokalMi;
		el.kartaEylemler.classList.toggle('tek-dugme', !lokalMi);
		if (lokalMi) {
			kartDurumGuncelle();
		}

		el.kartaZapas.hidden = true;
		el.kartaKopiuj.textContent = 'Kopiuj link';
		el.kartaBildirim.textContent = '';
		el.karta.hidden = false;
	}

	function kartKapat() {
		seciliOda = null;
		if (sahne) sahne.secimAyarla(null);
		el.karta.hidden = true;
		el.kartaZapas.hidden = true;
	}

	el.kartaKapat.addEventListener('click', kartKapat);

	el.kartaWejdz.addEventListener('click', () => {
		if (!seciliOda || !sahne) return;
		const hedefOda = seciliOda;
		kartKapat();
		spaceraGec(hedefOda, true);
	});

	el.kartaKopiuj.addEventListener('click', async () => {
		if (!seciliOda) return;
		const adres = `${temelUrl()}#${seciliOda.link}`;

		const yedekGoster = () => {
			el.linkZapasowy.value = adres;
			el.kartaZapas.hidden = false;
			el.linkZapasowy.focus();
			el.linkZapasowy.select();
			el.kartaBildirim.textContent = 'Zaznaczono adres do skopiowania.';
		};

		if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
			yedekGoster();
			return;
		}

		try {
			await navigator.clipboard.writeText(adres);
			el.kartaZapas.hidden = true;
			el.kartaKopiuj.textContent = 'Skopiowano';
			el.kartaBildirim.textContent = 'Skopiowano link do schowka.';
			if (kopyaZamanlayici) clearTimeout(kopyaZamanlayici);
			kopyaZamanlayici = setTimeout(() => {
				el.kartaKopiuj.textContent = 'Kopiuj link';
			}, 1800);
		} catch (err) {
			console.warn('Schowek odrzucił zapis, pokazano pole zapasowe:', err);
			yedekGoster();
		}
	});

	// Lista lokali olusturma ve guncelleme
	const lokalOdalar = plan.odalar.filter((o) => o.tur === 'lokal');

	function durumDegistir(odaId, yeniDurum) {
		durumlar.set(odaId, yeniDurum);
		depoyaYaz();
		if (sahne) sahne.odaDurumAyarla(odaId, yeniDurum);
		if (rzut) rzut.etiketDurumGuncelle(odaId, yeniDurum);
		if (plan2d) plan2d.durumGuncelle(odaId, yeniDurum);
		kartDurumGuncelle();
		listeyiCiz();
	}

	function listeyiCiz() {
		const ozet = wolneOzeti(plan.odalar, durumlar);
		el.listeWolnaM2.textContent = `Wolna powierzchnia: ${formatujM2(ozet.wolneAlani)}`;
		el.listeWolneSayisi.textContent = `${ozet.wolneSayisi} z ${ozet.toplamLokal} lokali`;

		el.dengeMetni.textContent =
			`Lokale ${formatujM2(alanDengesi.lokale)} + komunikacja i zaplecze ${formatujM2(alanDengesi.komunikacja)} + ściany, szyby i otwór schodów ${formatujM2(alanDengesi.sciany)} = ${formatujLiczbe(alanDengesi.katAlani)}\u00A0m²`;

		const gorunen = suzgec === 'wolne'
			? lokalOdalar.filter((o) => durumGetir(o.id) === 'wolne')
			: lokalOdalar;

		el.listeSatirlar.textContent = '';

		if (gorunen.length === 0) {
			const bos = document.createElement('li');
			bos.className = 'liste-bos';
			bos.textContent = 'Brak wolnych lokali dla wybranego filtra.';
			el.listeSatirlar.appendChild(bos);
			return;
		}

		const frag = document.createDocumentFragment();
		for (const oda of gorunen) {
			const st = durumGetir(oda.id);
			const li = document.createElement('li');
			li.className = 'liste-satir';
			li.dataset.odaId = oda.id;

			li.addEventListener('mouseenter', () => {
				if (sahne && aktifMod === 'lista') sahne.vurguAyarla(oda.id);
			});
			li.addEventListener('mouseleave', () => {
				if (sahne && aktifMod === 'lista') sahne.vurguAyarla(null);
			});

			const bilgi = document.createElement('div');
			bilgi.className = 'liste-satir-bilgi';

			const baslik = document.createElement('div');
			baslik.className = 'liste-satir-baslik';
			const nr = document.createElement('span');
			nr.className = 'liste-nr sayisal';
			nr.textContent = oda.nr;
			const ad = document.createElement('span');
			ad.className = 'liste-ad';
			ad.textContent = oda.nazwa;
			baslik.append(nr, ad);

			const m2 = document.createElement('div');
			m2.className = 'liste-m2 sayisal';
			m2.textContent = formatujM2(odaAlani(oda));

			bilgi.append(baslik, m2);

			const eylem = document.createElement('div');
			eylem.className = 'liste-satir-eylem';

			const dBtn = document.createElement('button');
			dBtn.type = 'button';
			dBtn.className = `durum-btn ${DURUM_SINIF[st] || 'durum-wolne'}`;
			dBtn.setAttribute('aria-label', `Zmień status lokalu ${oda.nr} ${oda.nazwa}, obecnie ${st}`);
			dBtn.appendChild(durumSpanOlustur(st));
			dBtn.addEventListener('click', () => {
				const siradaki = DURUM_SIRASI[(DURUM_SIRASI.indexOf(durumGetir(oda.id)) + 1) % DURUM_SIRASI.length];
				const oncekiSatirlar = Array.from(el.listeSatirlar.querySelectorAll('.liste-satir'));
				const oncekiIdx = oncekiSatirlar.findIndex((s) => s.dataset.odaId === oda.id);
				durumDegistir(oda.id, siradaki);
				const ayniBtn = el.listeSatirlar.querySelector(`.liste-satir[data-oda-id="${oda.id}"] .durum-btn`);
				if (ayniBtn) {
					ayniBtn.focus({ preventScroll: true });
				} else {
					const kalan = el.listeSatirlar.querySelectorAll('.liste-satir .durum-btn');
					if (kalan.length > 0) {
						const idx = Math.max(0, Math.min(kalan.length - 1, oncekiIdx));
						kalan[idx].focus({ preventScroll: true });
					} else {
						el.suzgecWolne.focus({ preventScroll: true });
					}
				}
			});

			const wBtn = document.createElement('button');
			wBtn.type = 'button';
			wBtn.className = 'satir-wejdz';
			wBtn.textContent = 'Wejdź';
			wBtn.disabled = !sahne;
			wBtn.setAttribute('aria-label', `Wejdź do lokalu ${oda.nr} ${oda.nazwa}`);
			wBtn.addEventListener('click', () => {
				if (sahne) spaceraGec(oda, true);
			});

			eylem.append(dBtn, wBtn);
			li.append(bilgi, eylem);
			frag.appendChild(li);
		}
		el.listeSatirlar.appendChild(frag);
	}

	el.suzgecHepsi.addEventListener('click', () => {
		suzgec = 'wszystkie';
		el.suzgecHepsi.setAttribute('aria-pressed', 'true');
		el.suzgecWolne.setAttribute('aria-pressed', 'false');
		listeyiCiz();
	});

	el.suzgecWolne.addEventListener('click', () => {
		suzgec = 'wolne';
		el.suzgecHepsi.setAttribute('aria-pressed', 'false');
		el.suzgecWolne.setAttribute('aria-pressed', 'true');
		listeyiCiz();
	});

	el.btnSifirla.addEventListener('click', () => {
		for (const oda of lokalOdalar) {
			const varsayilan = oda.status || 'wolne';
			durumlar.set(oda.id, varsayilan);
			if (sahne) sahne.odaDurumAyarla(oda.id, varsayilan);
			if (rzut) rzut.etiketDurumGuncelle(oda.id, varsayilan);
			if (plan2d) plan2d.durumGuncelle(oda.id, varsayilan);
		}
		try {
			window.localStorage.removeItem(DEPO_ANAHTAR);
		} catch (err) {
			console.warn('localStorage temizlenemedi:', err);
		}
		kartDurumGuncelle();
		listeyiCiz();
	});

	function modDugmeleriniGuncelle(mod) {
		document.body.dataset.mod = mod;
		el.stopka.hidden = mod === 'spacer';
		el.btnRzut.setAttribute('aria-pressed', mod === 'rzut' ? 'true' : 'false');
		el.btnSpacer.setAttribute('aria-pressed', mod === 'spacer' ? 'true' : 'false');
		el.btnLista.setAttribute('aria-pressed', mod === 'lista' ? 'true' : 'false');
	}

	function listeyiGoster(goster) {
		if (goster === !el.panelListy.hidden) return;
		if (!goster) listeKaydirma = listeKaydiranlar.map((oge) => oge.scrollTop);
		el.panelListy.hidden = !goster;
		if (goster) listeKaydiranlar.forEach((oge, i) => { oge.scrollTop = listeKaydirma[i]; });
	}

	function yardimKapat(kalici = false) {
		if (yardimZamanlayici) {
			clearTimeout(yardimZamanlayici);
			yardimZamanlayici = null;
		}
		if (kalici) yardimGosterildi = true;
		el.wskazowka.hidden = true;
	}

	function yardimGosterGerekirse() {
		if (yardimGosterildi) return;
		const dokunmatik = dokunmatikMi();
		el.wskazowka.textContent = dokunmatik
			? 'Przesuń palcem, aby się rozejrzeć. Dotknij podłogi, aby podejść.'
			: 'Przeciągnij, aby się rozejrzeć. Kliknij podłogę, aby podejść. Klawisze WASD lub strzałki: chodzenie.';
		el.wskazowka.hidden = false;
		if (!dokunmatik) {
			if (yardimZamanlayici) clearTimeout(yardimZamanlayici);
			yardimZamanlayici = setTimeout(() => {
				yardimKapat(true);
			}, 8000);
		}
	}

	/**
	 * Rzut 3D <-> Spacer arasinda ~1.4 sn yumusak kamera ucusu + duvar yukselmesi/inmesi.
	 */
	function ucusBaslat({ hedefMod, girisNoktasi = null, aninda = false, sure = hareketAzaltMi() ? 0.3 : 1.4 }) {
		if (!sahne) return;
		const oncekiGecis = gecisAnim;
		gecisAnim = null;

		if (aninda) sure = 0;
		const basPos = sahne.camera.position.clone();
		const basQuat = sahne.camera.quaternion.clone();
		const basFov = sahne.camera.fov;
		const basKes = Math.min(sahne.uKes.value, 3.05);

		if (hedefMod === 'spacer') {
			const bitPos = new THREE.Vector3(girisNoktasi.x, GOZ_YUKSEKLIGI, -girisNoktasi.y);
			const eul = new THREE.Euler(0, girisNoktasi.yaw, 0, 'YXZ');
			const bitQuat = new THREE.Quaternion().setFromEuler(eul);
			const bitFov = spacer.fovHesapla();

			rzut.etkinlestir(false);
			spacer.etkinlestir(false);
			kartKapat();
			listeyiGoster(false);
			el.plan2d.hidden = false;
			if (plan2d) plan2d.genislet(false);
			aktifMod = 'spacer';
			modDugmeleriniGuncelle('spacer');

			if (sure === 0) {
				sahne.modGorunumuAyarla(false);
				sahne.sufitGoster(true);
				sahne.uKesAyarla(100);
				spacer.konumaKur(girisNoktasi.x, girisNoktasi.y, girisNoktasi.yaw, 0);
				spacer.etkinlestir(true);
				yardimGosterGerekirse();
				sahne.cizGerekirse(true);
				return;
			}

			sahne.ortuleriGoster(false);
			gecisAnim = {
				hedefMod: 'spacer',
				girisNoktasi,
				basPos,
				bitPos,
				basQuat,
				bitQuat,
				basFov,
				bitFov,
				basKes,
				bitKes: 3.05,
				sureMs: sure * 1000,
				basZaman: performance.now(),
			};
			sahne.isaretleKirli();
		} else {
			// Rzut veya Lista (ikisi de Rzut 3D kamerasi kullanir)
			const rzutMod = hedefMod;
			const oncekiMod = aktifMod;
			aktifMod = rzutMod;
			if (rzutMod !== 'lista') listeyiGoster(false);
			modDugmeleriniGuncelle(rzutMod);
			el.plan2d.hidden = true;
			yardimKapat(false);
			if (rzutMod === 'lista') {
				listeyiGoster(true);
				kartKapat();
			}

			// Zaten Rzut/Lista arasinda geciyorsak (ve aktif ucus yoksa) duvar ucusu gerekmez
			if ((!oncekiGecis && oncekiMod !== 'spacer') || sure === 0) {
				spacer.etkinlestir(false);
				sahne.sufitGoster(false);
				sahne.uKesAyarla(1.7);
				sahne.modGorunumuAyarla(true);
				if (oncekiGecis || oncekiMod === 'spacer' || sure === 0) {
					rzut.kadrajaOtur();
				} else if (oncekiMod !== rzutMod) {
					rzut.kadrajaGec({ aninda: hareketAzaltMi(), aciyiKoru: true });
				}
				rzut.etkinlestir(true);
				sahne.cizGerekirse(true);
				return;
			}

			rzut.etkinlestir(false);
			spacer.etkinlestir(false);
			const hedefKadraj = rzut.idealKadrajHesapla();
			const geciciKam = sahne.camera.clone();
			geciciKam.position.copy(hedefKadraj.position);
			geciciKam.lookAt(hedefKadraj.target);
			const bitQuat = geciciKam.quaternion.clone();

			gecisAnim = {
				hedefMod: rzutMod,
				hedefKadraj,
				basPos,
				bitPos: hedefKadraj.position,
				basQuat,
				bitQuat,
				basFov,
				bitFov: hedefKadraj.fovDeg,
				basKes,
				bitKes: 1.7,
				sureMs: sure * 1000,
				basZaman: performance.now(),
			};
			sahne.isaretleKirli();
		}
	}

	function gecmisOku(oda) {
		const kayit = window.history.state;
		if (!kayit || typeof kayit !== 'object' || typeof kayit.eklendi !== 'boolean') return null;
		if (kayit.mod === 'spacer' && (oda || !window.location.hash) && kayit.link === (oda?.link ?? null)) return kayit;
		if ((kayit.mod === 'rzut' || kayit.mod === 'lista') && kayit.link === null && !oda && !kayit.eklendi) {
			return kayit;
		}
		return null;
	}

	function gecmisYaz(mod, link = null, eklendi = false, ekle = false,
		adres = `${window.location.pathname}${window.location.search}${link ? `#${link}` : ''}`) {
		const kayit = { mod, link, eklendi };
		try {
			if (ekle) window.history.pushState(kayit, '', adres);
			else window.history.replaceState(kayit, '', adres);
			return true;
		} catch (err) {
			console.warn('Nie udało się zaktualizować adresu:', err);
			return false;
		}
	}

	function spacerGoster(oda, yumusak) {
		const link = oda?.link ?? null;
		if (gecisAnim?.hedefMod === 'spacer' && aktifOdaLink === link && yumusak) return;
		aktifOdaLink = link;
		if (aktifMod === 'spacer' && !gecisAnim && yumusak) {
			spacer.odayaGit(oda);
		} else {
			ucusBaslat({ hedefMod: 'spacer', girisNoktasi: kolizje.giris(oda), aninda: !yumusak });
		}
	}

	function geriBekleyisiniTemizle() {
		clearTimeout(geriZamanlayici);
		geriZamanlayici = null;
		geriHedefi = null;
		gecikenGeri = false;
	}

	function spaceraGec(hedefOda = null, yumusak = true) {
		if (!sahne || geriHedefi !== null) return false;
		const ekle = aktifMod !== 'spacer';
		if (!ekle && !hedefOda) return false;
		geriBekleyisiniTemizle();
		const adresOda = hashOdaOku(plan);
		const kayit = gecmisOku(adresOda);
		if (ekle && kayit?.mod !== aktifMod) {
			gecmisYaz(aktifMod, null, false, false, adresOda ? undefined : window.location.href);
		}
		const eklendi = ekle || (!gecmisEklemeBasarisiz && kayit?.eklendi === true);
		const tabanAdresi = ekle ? window.location.href : null;
		const yazildi = gecmisYaz('spacer', hedefOda?.link ?? null, eklendi, ekle);
		if (ekle) {
			spacerTabanAdresi = yazildi ? tabanAdresi : null;
			gecmisEklemeBasarisiz = !yazildi;
		}
		spacerGoster(hedefOda, yumusak);
		return true;
	}

	function planNoktasiSec(x, y) {
		if (aktifMod !== 'spacer' || geriHedefi !== null || kolizje.planNoktasiEngelli(x, y)) return false;
		const oda = kolizje.odaBul(x, y);
		if (oda) return spaceraGec(oda);

		const konum = gecisAnim?.girisNoktasi ?? spacer.konumGetir();
		const hedef = kolizje.koridoraGiris(x, y, konum.yaw);
		if (!hedef) return false;
		const kayit = gecmisOku(hashOdaOku(plan));
		aktifOdaLink = null;
		gecmisYaz('spacer', null, !gecmisEklemeBasarisiz && kayit?.eklendi === true);
		if (gecisAnim) {
			ucusBaslat({ hedefMod: 'spacer', girisNoktasi: hedef, sure: hareketAzaltMi() ? 0.1 : 0.25 });
		} else {
			if (hedef.yaw === konum.yaw) hedef.pitch = konum.pitch;
			spacer.noktayaGit(hedef);
		}
		return true;
	}

	function rzutVeyaLista(mod) {
		aktifOdaLink = null;
		if (aktifMod !== mod) ucusBaslat({ hedefMod: mod });
	}

	function spacerdanCik(mod) {
		if (geriHedefi !== null) return;
		const kayit = gecmisOku(hashOdaOku(plan));
		if (aktifMod === 'spacer' && !gecmisEklemeBasarisiz && kayit?.eklendi && window.history.length > 1) {
			geriHedefi = mod;
			geriZamanlayici = setTimeout(() => {
				geriZamanlayici = null;
				geriHedefi = null;
				gecikenGeri = true;
				gecmisYaz(mod);
				rzutVeyaLista(mod);
			}, 500);
			try {
				window.history.back();
				return;
			} catch (err) {
				geriBekleyisiniTemizle();
				console.warn('Nie udało się zaktualizować adresu:', err);
			}
		}
		gecmisYaz(mod);
		rzutVeyaLista(mod);
	}

	el.btnRzut.addEventListener('click', () => {
		if (sahne) spacerdanCik('rzut');
	});

	el.btnSpacer.addEventListener('click', () => {
		if (!sahne) return;
		spaceraGec(seciliOda, true);
	});

	el.btnLista.addEventListener('click', () => {
		if (!sahne) {
			aktifMod = 'lista';
			modDugmeleriniGuncelle('lista');
			listeyiGoster(true);
			gecmisYaz('lista');
			return;
		}
		spacerdanCik('lista');
	});

	window.addEventListener('keydown', (ev) => {
		if (ev.key === 'Escape') {
			if (!el.karta.hidden) {
				kartKapat();
			} else if (plan2d && el.plan2d.classList.contains('genis')) {
				plan2d.genislet(false);
			}
		}
	});

	function gecmisiUygula(ev) {
		if (!sahne) return;
		const oda = hashOdaOku(plan);
		const kayit = gecmisOku(oda);
		if (ev.type === 'popstate') {
			gecmisEklemeBasarisiz = false;
			// Zaman asimindan sonra ulasilan taban kaydi secili gorunumu korur.
			const mod = geriHedefi ?? (gecikenGeri && aktifMod !== 'spacer' ? aktifMod : null);
			geriBekleyisiniTemizle();
			const tabanKaydi = (!oda && kayit?.mod !== 'spacer') || window.location.href === spacerTabanAdresi;
			if (mod !== null && tabanKaydi) {
				gecmisYaz(mod);
				rzutVeyaLista(mod);
				return;
			}
		} else {
			geriBekleyisiniTemizle();
		}
		if (kayit) {
			// popstate'ten sonra gelen hashchange ayni gecisi yeniden baslatmaz.
			if (kayit.mod !== 'spacer') rzutVeyaLista(kayit.mod);
			else if (aktifMod !== 'spacer' || aktifOdaLink !== kayit.link) spacerGoster(oda, true);
		} else if (oda) {
			gecmisYaz('spacer', oda.link);
			spacerGoster(oda, true);
		} else if (!window.location.hash) {
			gecmisYaz('rzut');
			rzutVeyaLista('rzut');
		}
	}

	window.addEventListener('popstate', gecmisiUygula);
	window.addEventListener('hashchange', (ev) => {
		if (ev.newURL === window.location.href) gecmisiUygula(ev);
	});

	let boyutZamanlayici = null;

	function ucusHedefiniGuncelle() {
		if (!gecisAnim || !sahne) return;
		if (gecisAnim.hedefMod === 'spacer') {
			gecisAnim.bitFov = spacer.fovHesapla();
		} else {
			const hedefKadraj = rzut.idealKadrajHesapla();
			const geciciKam = sahne.camera.clone();
			geciciKam.position.copy(hedefKadraj.position);
			geciciKam.lookAt(hedefKadraj.target);
			gecisAnim.hedefKadraj = hedefKadraj;
			gecisAnim.bitPos = hedefKadraj.position;
			gecisAnim.bitQuat = geciciKam.quaternion.clone();
			gecisAnim.bitFov = hedefKadraj.fovDeg;
		}
		sahne.isaretleKirli();
	}

	function boyutDegisti() {
		if (!sahne) return;
		sahne.boyutGuncelle(window.innerWidth, window.innerHeight);
		if (plan2d) plan2d.boyutGuncelle();
		if (gecisAnim) {
			ucusHedefiniGuncelle();
		} else if (aktifMod === 'spacer') {
			spacer.boyutGuncelle();
		} else {
			rzut.etiketleriGuncelle();
		}
		if (boyutZamanlayici) clearTimeout(boyutZamanlayici);
		boyutZamanlayici = setTimeout(() => {
			boyutZamanlayici = null;
			if (!sahne) return;
			sahne.boyutGuncelle(window.innerWidth, window.innerHeight);
			if (plan2d) plan2d.boyutGuncelle();
			if (gecisAnim) {
				ucusHedefiniGuncelle();
			} else if (aktifMod === 'spacer') {
				spacer.boyutGuncelle();
			} else {
				rzut.kadrajaGec({ aninda: hareketAzaltMi(), aciyiKoru: true });
			}
		}, 150);
	}

	window.addEventListener('resize', boyutDegisti);
	window.addEventListener('orientationchange', boyutDegisti);

	// Ilk acilista adres veya yenilenen gecmis kaydi dogrudan uygulanir.
	listeyiCiz();

	if (sahne) {
		const baslangicOda = hashOdaOku(plan);
		const kayit = gecmisOku(baslangicOda);
		if (baslangicOda || kayit?.mod === 'spacer') {
			if (!kayit) gecmisYaz('spacer', baslangicOda.link);
			spacerGoster(baslangicOda, false);
		} else {
			const mod = kayit?.mod ?? 'rzut';
			if (!kayit && !window.location.hash) gecmisYaz(mod);
			ucusBaslat({ hedefMod: mod, aninda: true });
		}
	} else {
		aktifMod = 'lista';
		modDugmeleriniGuncelle('lista');
		el.panelListy.hidden = false;
	}

	el.ekranLadowania.hidden = true;

	// Deneme kancasi (yalniz adreste ?deneme varsa)
	const denemeModu = new URLSearchParams(window.location.search).has('deneme');
	if (denemeModu) {
		window.__kat = {
			hazir: true,
			gorunum: () => aktifMod,
			konum: () => {
				if (spacer) {
					const k = spacer.konumGetir();
					return {
						x: k.x,
						y: k.y,
						z: k.z,
						planX: k.planX,
						planY: k.planY,
						yaw: k.yaw,
						pitch: k.pitch,
						odaId: k.oda ? k.oda.id : null,
					};
				}
				return { x: 0, y: 0, z: 0, planX: 0, planY: 0, yaw: 0, pitch: 0, odaId: null };
			},
			git: (odaId) => {
				if (!sahne) return false;
				const oda = plan.odalar.find((o) => o.id === odaId || o.link === odaId);
				return oda ? spaceraGec(oda, false) : false;
			},
			tikla: (clientX, clientY) => {
				const bosNokta = { x: null, y: null, yukseklik: null };
				const karar = spacer?.tiklamaKarari(clientX, clientY);
				return {
					tur: karar?.tur ?? null,
					nokta: karar?.nokta ?? bosNokta,
					hedef: karar?.hedef ?? null,
					yolVar: Boolean(karar?.yol.length),
				};
			},
			yuru: (dx, dz) => {
				if (!spacer) return null;
				const res = spacer.yuru(dx, dz);
				if (sahne) sahne.cizGerekirse(true);
				return res;
			},
			durum: () => Object.fromEntries(durumlar),
			kosekler: () => (rzut ? rzut.kosekler() : []),
			manzaraU: (yonX, yonZ) => (sahne ? sahne.manzaraU(yonX, yonZ) : null),
			info: () => ({
				alanDengesi,
				wolne: wolneOzeti(plan.odalar, durumlar),
				fps: Math.round(fpsOrtalama),
				cizimSayisi: sahne ? sahne.cizimSayisi : 0,
				webgl2: webgl2Var,
				carpiyorMu: (x, y) => kolizje.carpiyorMu(x, y),
				duvarKesisimi: (x0, y0, x1, y1) => kolizje.duvarKesisimi(x0, y0, x1, y1),
				odaSayisi: plan.odalar.length,
			}),
		};
	}

	// Ana dongu (hareket yokken gereksiz cizim yapmaz)
	function dongu(simdi) {
		requestAnimationFrame(dongu);
		const dt = Math.min(0.05, Math.max(0.001, (simdi - sonKareZamani) / 1000));
		sonKareZamani = simdi;

		if (!sahne) return;

		if (gecisAnim) {
			const gecenMs = Math.max(0, simdi - gecisAnim.basZaman);
			const t = Math.min(1, gecenMs / Math.max(10, gecisAnim.sureMs));
			const e = easeInOutCubic(t);

			sahne.camera.position.lerpVectors(gecisAnim.basPos, gecisAnim.bitPos, e);
			sahne.camera.quaternion.slerpQuaternions(gecisAnim.basQuat, gecisAnim.bitQuat, e);
			sahne.camera.fov = gecisAnim.basFov + (gecisAnim.bitFov - gecisAnim.basFov) * e;
			sahne.camera.updateProjectionMatrix();

			const kes = gecisAnim.basKes + (gecisAnim.bitKes - gecisAnim.basKes) * e;
			sahne.uKesAyarla(kes);

			if (gecisAnim.hedefMod === 'spacer') {
				const iceride = sahne.camera.position.y < 3.6;
				sahne.arkaPlanModu(!iceride);
				sahne.sufitGoster(sahne.camera.position.y < 2.9);
			} else {
				const iceride = sahne.camera.position.y < 3.6 && t < 0.35;
				sahne.arkaPlanModu(!iceride);
				sahne.sufitGoster(sahne.camera.position.y < 2.75 && t < 0.2);
			}

			sahne.isaretleKirli();

			if (t >= 1) {
				const biten = gecisAnim;
				gecisAnim = null;
				if (biten.hedefMod === 'spacer') {
					sahne.uKesAyarla(100);
					sahne.sufitGoster(true);
					sahne.modGorunumuAyarla(false);
					spacer.konumaKur(
						biten.girisNoktasi.x,
						biten.girisNoktasi.y,
						biten.girisNoktasi.yaw,
						0
					);
					spacer.etkinlestir(true);
					yardimGosterGerekirse();
				} else {
					sahne.uKesAyarla(1.7);
					sahne.sufitGoster(false);
					sahne.modGorunumuAyarla(true);
					rzut.kadrajUygula(biten.hedefKadraj);
					rzut.etkinlestir(true);
				}
			}
		} else if (aktifMod === 'spacer') {
			spacer.guncelle(dt);
		} else {
			rzut.guncelle(simdi);
		}

		sahne.cizGerekirse(false);

		kareSayaci += 1;
		const pencere = simdi - fpsPencereBas;
		if (pencere >= 500) {
			fpsOrtalama = (kareSayaci * 1000) / pencere;
			kareSayaci = 0;
			fpsPencereBas = simdi;
		}
	}

	requestAnimationFrame(dongu);
}

baslat();
