/**
 * Rzut 3D gorunumu: OrbitControls, kat sinirina uyumlu kamera kadraji,
 * oda HTML etiketleri (cakisma gizlemeli), hover vurgusu ve tiklama secimi.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { odaAlani, formatujM2 } from './pole.js';
import { METIN } from './dil.js';

const POLAR_MIN = THREE.MathUtils.degToRad(15);
const POLAR_MAX = THREE.MathUtils.degToRad(68);
const KADRAJ_GECIS_SURE = 0.4;
const ETIKET_KAYMA_PX = 26;

function easeInOutCubic(t) {
	return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Rzut 3D denetleyicisi.
 */
export function rzutKur({
	sahne,
	plan,
	canvas,
	etiketKatmani,
	onOdaTikla,
	onBosTikla,
	durumGetir,
}) {
	const { camera, tiklanabilirOrtuler } = sahne;
	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.minPolarAngle = POLAR_MIN;
	controls.maxPolarAngle = POLAR_MAX;
	controls.minDistance = 8;
	controls.maxDistance = 125;
	controls.panSpeed = 0.85;
	controls.rotateSpeed = 0.72;
	controls.zoomSpeed = 0.9;
	controls.screenSpacePanning = false;
	controls.target.set(plan.kat.w * 0.5, 0, -plan.kat.d * 0.5);

	const katW = plan.kat.w;
	const katD = plan.kat.d;
	const katKoseleri = [
		new THREE.Vector3(0, 0, 0),
		new THREE.Vector3(katW, 0, 0),
		new THREE.Vector3(0, 0, -katD),
		new THREE.Vector3(katW, 0, -katD),
		new THREE.Vector3(0, 1.7, 0),
		new THREE.Vector3(katW, 1.7, 0),
		new THREE.Vector3(0, 1.7, -katD),
		new THREE.Vector3(katW, 1.7, -katD),
	];

	const ustCubukEl = document.querySelector('.ust-cubuk');
	const stopkaEl = document.getElementById('stopka');
	const panelListyEl = document.getElementById('panel-listy');

	let etkin = false;
	let hareketVar = false;
	let kadrajGecis = null;

	const hedefSinir = {
		minX: 2,
		maxX: katW - 2,
		minZ: -(katD - 2),
		maxZ: -2,
	};

	function hedefSinirlariniGuncelle(hedef) {
		hedefSinir.minX = Math.min(2, hedef.x - 1);
		hedefSinir.maxX = Math.max(katW - 2, hedef.x + 1);
		hedefSinir.minZ = Math.min(-(katD - 2), hedef.z - 1);
		hedefSinir.maxZ = Math.max(-2, hedef.z + 1);
	}

	controls.addEventListener('change', () => {
		if (!etkin) return;
		hedefiSinirla();
		sahne.isaretleKirli();
		etiketleriGuncelle();
	});
	controls.addEventListener('start', () => {
		hareketVar = true;
		kadrajGecis = null;
	});
	controls.addEventListener('end', () => {
		hareketVar = false;
	});

	function hedefiSinirla() {
		const eskiX = controls.target.x;
		const eskiY = controls.target.y;
		const eskiZ = controls.target.z;
		const yeniX = Math.max(hedefSinir.minX, Math.min(hedefSinir.maxX, eskiX));
		const yeniY = 0;
		const yeniZ = Math.max(hedefSinir.minZ, Math.min(hedefSinir.maxZ, eskiZ));
		const dx = yeniX - eskiX;
		const dy = yeniY - eskiY;
		const dz = yeniZ - eskiZ;
		if (dx !== 0 || dy !== 0 || dz !== 0) {
			controls.target.set(yeniX, yeniY, yeniZ);
			camera.position.x += dx;
			camera.position.y += dy;
			camera.position.z += dz;
		}
	}

	function gorunurDikdortgenHesapla(ozelKenar = null) {
		const w = window.innerWidth;
		const h = Math.max(1, window.innerHeight);
		const mobil = w < 768;
		const kenar = ozelKenar !== null ? ozelKenar : (mobil ? 12 : 24);

		let ust = 0;
		if (ustCubukEl) {
			const r = ustCubukEl.getBoundingClientRect();
			if (r.height > 0) ust = Math.max(0, r.bottom);
		}

		let alt = h;
		if (stopkaEl && !stopkaEl.hidden) {
			const cs = window.getComputedStyle(stopkaEl);
			if (cs.display !== 'none' && cs.visibility !== 'hidden') {
				const r = stopkaEl.getBoundingClientRect();
				if (r.height > 0) alt = Math.min(h, r.top);
			}
		}

		let sol = kenar;
		let sag = w - kenar;
		let tepe = ust + kenar;
		let taban = alt - kenar;

		if (panelListyEl && !panelListyEl.hidden) {
			const cs = window.getComputedStyle(panelListyEl);
			if (cs.display !== 'none' && cs.visibility !== 'hidden') {
				const pr = panelListyEl.getBoundingClientRect();
				if (pr.width > 0 && pr.height > 0) {
					if (pr.width < w * 0.85 && pr.left > w * 0.2) {
						sag = Math.min(sag, pr.left - kenar);
					} else if (pr.top - tepe > 120) {
						taban = Math.min(taban, pr.top - kenar);
					}
				}
			}
		}

		if (sag <= sol + 40) {
			sol = kenar;
			sag = w - kenar;
		}
		if (taban <= tepe + 40) {
			tepe = ust + kenar;
			taban = alt - kenar;
		}

		return {
			left: sol,
			right: sag,
			top: tepe,
			bottom: taban,
			cx: 0.5 * (sol + sag),
			cy: 0.5 * (tepe + taban),
		};
	}

	const geciciKam = new THREE.PerspectiveCamera(40, 1, 0.08, 360);
	const geciciVec = new THREE.Vector3();

	function kutuIzdusumOlc(kam, w, h) {
		kam.updateMatrixWorld(true);
		let minX = Infinity;
		let maxX = -Infinity;
		let minY = Infinity;
		let maxY = -Infinity;
		let arkada = false;
		for (let i = 0; i < katKoseleri.length; i++) {
			geciciVec.copy(katKoseleri[i]).project(kam);
			if (geciciVec.z < -1 || geciciVec.z > 1) {
				arkada = true;
			}
			const sx = (geciciVec.x * 0.5 + 0.5) * w;
			const sy = (-geciciVec.y * 0.5 + 0.5) * h;
			if (sx < minX) minX = sx;
			if (sx > maxX) maxX = sx;
			if (sy < minY) minY = sy;
			if (sy > maxY) maxY = sy;
		}
		return { minX, maxX, minY, maxY, arkada };
	}

	/**
	 * Kat kutusunun 8 kosesini gercek projeksiyonla gorunur dikdortgene sigdirir.
	 * Mesafeyi ikili aramayla bulur, y=0 duzleminde hedef kaydirarak kutuyu ortalar.
	 */
	function idealKadrajHesapla({ polar: ozelPolar = null, azimut: ozelAzimut = null } = {}) {
		const w = window.innerWidth;
		const h = Math.max(1, window.innerHeight);
		const aspect = w / h;
		const dikeyTelefon = aspect < 0.78;

		const fovDeg = dikeyTelefon ? 50 : 40;
		const vFov = THREE.MathUtils.degToRad(fovDeg);

		const polar = ozelPolar !== null
			? THREE.MathUtils.clamp(ozelPolar, POLAR_MIN, POLAR_MAX)
			: THREE.MathUtils.degToRad(dikeyTelefon ? 30 : 46);
		const azimut = ozelAzimut !== null
			? ozelAzimut
			: THREE.MathUtils.degToRad(dikeyTelefon ? 86 : 11);

		const vis = gorunurDikdortgenHesapla();

		geciciKam.fov = fovDeg;
		geciciKam.aspect = aspect;
		geciciKam.updateProjectionMatrix();

		const dir = new THREE.Vector3(
			Math.sin(polar) * Math.sin(azimut),
			Math.cos(polar),
			Math.sin(polar) * Math.cos(azimut)
		);
		const sagVek = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
		const ileriYatay = new THREE.Vector3(-dir.x, 0, -dir.z).normalize();
		const tanHalfV = Math.tan(vFov * 0.5);
		const cosPolar = Math.max(0.2, Math.cos(polar));

		function merkezle(mesafe, yineleme) {
			let tx = katW * 0.5;
			let tz = -katD * 0.5;
			const ppm = h / (2 * mesafe * tanHalfV);
			let b = null;
			for (let k = 0; k < yineleme; k++) {
				geciciKam.position.set(
					tx + dir.x * mesafe,
					dir.y * mesafe,
					tz + dir.z * mesafe
				);
				geciciKam.lookAt(tx, 0, tz);
				b = kutuIzdusumOlc(geciciKam, w, h);
				if (b.arkada) break;
				const errX = 0.5 * (b.minX + b.maxX) - vis.cx;
				const errY = 0.5 * (b.minY + b.maxY) - vis.cy;
				if (Math.abs(errX) < 0.25 && Math.abs(errY) < 0.25) break;
				const dR = errX / ppm;
				const dH = -errY / (ppm * cosPolar);
				tx += sagVek.x * dR + ileriYatay.x * dH;
				tz += sagVek.z * dR + ileriYatay.z * dH;
			}
			geciciKam.position.set(
				tx + dir.x * mesafe,
				dir.y * mesafe,
				tz + dir.z * mesafe
			);
			geciciKam.lookAt(tx, 0, tz);
			b = kutuIzdusumOlc(geciciKam, w, h);
			return { tx, tz, b };
		}

		let lo = 12;
		let hi = 240;
		const icMarj = 1;
		for (let i = 0; i < 24; i++) {
			const mid = 0.5 * (lo + hi);
			const res = merkezle(mid, 5);
			const b = res.b;
			const sigiyor =
				!b.arkada &&
				b.minX >= vis.left + icMarj &&
				b.maxX <= vis.right - icMarj &&
				b.minY >= vis.top + icMarj &&
				b.maxY <= vis.bottom - icMarj;
			if (sigiyor) {
				hi = mid;
			} else {
				lo = mid;
			}
		}

		const son = merkezle(hi, 7);
		const target = new THREE.Vector3(son.tx, 0, son.tz);
		const position = new THREE.Vector3(
			target.x + dir.x * hi,
			dir.y * hi,
			target.z + dir.z * hi
		);

		return { position, target, fovDeg, mesafe: hi };
	}

	function kadrajUygula(kadraj) {
		kadrajGecis = null;
		hedefSinirlariniGuncelle(kadraj.target);
		controls.maxDistance = Math.max(125, kadraj.mesafe * 1.4);
		camera.fov = kadraj.fovDeg;
		camera.updateProjectionMatrix();
		camera.position.copy(kadraj.position);
		controls.target.copy(kadraj.target);
		controls.update();
		camera.updateMatrixWorld(true);
		sahne.isaretleKirli();
		etiketleriGuncelle();
	}

	function kadrajaOtur() {
		kadrajUygula(idealKadrajHesapla());
	}

	/**
	 * Lista acilip kapaninca mevcut gorunum acisini koruyarak yeni gorunur alana gecis yapar.
	 */
	function kadrajaGec({ aninda = false, aciyiKoru = true } = {}) {
		let secenek = {};
		if (aciyiKoru) {
			const off = camera.position.clone().sub(controls.target);
			if (off.lengthSq() > 1e-4) {
				const sph = new THREE.Spherical().setFromVector3(off);
				secenek = { polar: sph.phi, azimut: sph.theta };
			}
		}
		const hedef = idealKadrajHesapla(secenek);
		hedefSinirlariniGuncelle(hedef.target);
		controls.maxDistance = Math.max(125, hedef.mesafe * 1.4);

		if (
			aninda ||
			(camera.position.distanceTo(hedef.position) < 0.05 &&
				controls.target.distanceTo(hedef.target) < 0.05 &&
				Math.abs(camera.fov - hedef.fovDeg) < 0.1)
		) {
			kadrajUygula(hedef);
			return;
		}

		kadrajGecis = {
			basPos: camera.position.clone(),
			bitPos: hedef.position.clone(),
			basTarget: controls.target.clone(),
			bitTarget: hedef.target.clone(),
			basFov: camera.fov,
			bitFov: hedef.fovDeg,
			sureMs: KADRAJ_GECIS_SURE * 1000,
			basZaman: performance.now(),
		};
		sahne.isaretleKirli();
	}

	function kosekler() {
		camera.updateMatrixWorld(true);
		const w = window.innerWidth;
		const h = Math.max(1, window.innerHeight);
		const v = new THREE.Vector3();
		return katKoseleri.map((k) => {
			v.copy(k).project(camera);
			return {
				x: (v.x * 0.5 + 0.5) * w,
				y: (-v.y * 0.5 + 0.5) * h,
			};
		});
	}

	// HTML oda etiketleri (yalniz lokal odalar)
	const etiketler = [];
	const lokalOdalar = plan.odalar.filter((o) => o.tur === 'lokal');
	// Buyuk odalara oncelik ver; esit alanli bitisik odalari soldan saga sirala ki ortadaki sikismasin
	const siraliLokaller = [...lokalOdalar].sort((a, b) => {
		const fark = odaAlani(b) - odaAlani(a);
		if (Math.abs(fark) > 0.1) return fark;
		return a.x0 - b.x0 || a.y0 - b.y0;
	});

	etiketKatmani.textContent = '';
	for (const oda of siraliLokaller) {
		const el = document.createElement('div');
		el.className = 'oda-etiket';
		el.dataset.odaId = oda.id;
		el.dataset.status = durumGetir(oda.id);

		const nokta = document.createElement('span');
		nokta.className = 'oda-etiket-nokta';
		nokta.setAttribute('aria-hidden', 'true');

		const nr = document.createElement('span');
		nr.className = 'oda-etiket-nr';
		nr.textContent = oda.nr;

		const m2 = document.createElement('span');
		m2.className = 'oda-etiket-m2';
		m2.textContent = formatujM2(odaAlani(oda));

		el.append(nokta, nr, m2);
		if (METIN.etiketteAd) {
			const ad = document.createElement('span');
			ad.className = 'oda-etiket-ad';
			ad.textContent = oda.nazwa;
			el.prepend(ad);
		}
		etiketKatmani.appendChild(el);

		etiketler.push({
			oda,
			el,
			pos: new THREE.Vector3(
				0.5 * (oda.x0 + oda.x1),
				0.3,
				-0.5 * (oda.y0 + oda.y1)
			),
			gorunur: false,
			dar: false,
			tamW: 88,
			tamH: 24,
			darW: 52,
			darH: 24,
		});
	}

	let olcumGecerli = false;
	let olcumMobil = null;

	function etiketOlculeriniOku() {
		if (etiketKatmani.hidden) return;
		const mobil = window.innerWidth < 768;
		if (olcumGecerli && olcumMobil === mobil) return;

		for (let i = 0; i < etiketler.length; i++) {
			etiketler[i].el.classList.remove('dar');
			if (METIN.etiketteAd) etiketler[i].el.classList.remove('adli');
		}
		for (let i = 0; i < etiketler.length; i++) {
			const r = etiketler[i].el.getBoundingClientRect();
			if (r.width > 0 && r.height > 0) {
				etiketler[i].tamW = Math.ceil(r.width);
				etiketler[i].tamH = Math.ceil(r.height);
			}
		}

		for (let i = 0; i < etiketler.length; i++) {
			etiketler[i].el.classList.add('dar');
		}
		for (let i = 0; i < etiketler.length; i++) {
			const r = etiketler[i].el.getBoundingClientRect();
			if (r.width > 0 && r.height > 0) {
				etiketler[i].darW = Math.ceil(r.width);
				etiketler[i].darH = Math.ceil(r.height);
			}
		}

		if (METIN.etiketteAd && !mobil) {
			for (const item of etiketler) {
				item.el.classList.remove('dar');
				item.el.classList.add('adli');
			}
			for (const item of etiketler) {
				const r = item.el.getBoundingClientRect();
				if (r.width > 0 && r.height > 0) {
					item.adW = Math.ceil(r.width);
					item.adH = Math.ceil(r.height);
				}
			}
			for (const item of etiketler) item.el.classList.remove('adli');
		}
		for (let i = 0; i < etiketler.length; i++) {
			etiketler[i].el.classList.toggle('dar', etiketler[i].dar);
		}
		olcumGecerli = true;
		olcumMobil = mobil;
	}

	if (document.fonts && document.fonts.ready) {
		document.fonts.ready.then(() => {
			olcumGecerli = false;
			if (etkin) etiketleriGuncelle();
		});
	}

	const proj = new THREE.Vector3();
	const adKaymalari = METIN.etiketteAd ? [0, -10, 10, -20, 20, -30, 30, -38, 38] : null;
	const odaDuzlemi = METIN.etiketteAd ? new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.022) : null;
	const adMerkezi = METIN.etiketteAd ? new THREE.Vector3() : null;

	function etiketleriGuncelle() {
		if (!etkin) return;
		etiketOlculeriniOku();
		camera.updateMatrixWorld();
		const w = window.innerWidth;
		const h = Math.max(1, window.innerHeight);
		const mobil = w < 768;
		const vis = gorunurDikdortgenHesapla(8);
		const solSinir = vis.left;
		const sagSinir = vis.right;
		const ustSinir = vis.top;
		const altSinir = vis.bottom;

		const yerlesen = [];

		function sigarMi(cx, cy, bw, bh, kendiIndex) {
			const x0 = cx - bw * 0.5;
			const x1 = cx + bw * 0.5;
			const y0 = cy - bh * 0.5;
			const y1 = cy + bh * 0.5;
			if (x0 < solSinir || x1 > sagSinir || y0 < ustSinir || y1 > altSinir) {
				return false;
			}
			for (let j = 0; j < yerlesen.length; j++) {
				if (j === kendiIndex) continue;
				const r = yerlesen[j];
				if (x0 < r[2] + 4 && x1 > r[0] - 4 && y0 < r[3] + 3 && y1 > r[1] - 3) {
					return false;
				}
			}
			return true;
		}

		for (let i = 0; i < etiketler.length; i++) {
			const item = etiketler[i];
			if (METIN.etiketteAd) item.el.classList.remove('adli');
			proj.copy(item.pos).project(camera);
			if (proj.z < -1 || proj.z > 1) {
				if (item.gorunur) {
					item.el.style.visibility = 'hidden';
					item.gorunur = false;
				}
				continue;
			}
			const sx = (proj.x * 0.5 + 0.5) * w;
			const sy = (-proj.y * 0.5 + 0.5) * h;

			let secilen = null;
			if (!mobil && sigarMi(sx, sy, item.tamW, item.tamH)) {
				secilen = { cx: sx, cy: sy, dar: false, bw: item.tamW, bh: item.tamH };
			} else if (sigarMi(sx, sy, item.darW, item.darH)) {
				secilen = { cx: sx, cy: sy, dar: true, bw: item.darW, bh: item.darH };
			} else if (sigarMi(sx, sy + ETIKET_KAYMA_PX, item.darW, item.darH)) {
				secilen = { cx: sx, cy: sy + ETIKET_KAYMA_PX, dar: true, bw: item.darW, bh: item.darH };
			} else if (sigarMi(sx, sy - ETIKET_KAYMA_PX, item.darW, item.darH)) {
				secilen = { cx: sx, cy: sy - ETIKET_KAYMA_PX, dar: true, bw: item.darW, bh: item.darH };
			}

			if (!secilen) {
				if (item.gorunur) {
					item.el.style.visibility = 'hidden';
					item.gorunur = false;
				}
			} else {
				const x0 = secilen.cx - secilen.bw * 0.5;
				const y0 = secilen.cy - secilen.bh * 0.5;
				if (METIN.etiketteAd && !mobil) item.kutuIndex = yerlesen.length;
				yerlesen.push([x0, y0, x0 + secilen.bw, y0 + secilen.bh]);
				if (item.dar !== secilen.dar) {
					item.el.classList.toggle('dar', secilen.dar);
					item.dar = secilen.dar;
				}
				item.el.style.transform = `translate3d(${Math.round(secilen.cx)}px, ${Math.round(secilen.cy)}px, 0) translate(-50%, -50%)`;
				if (!item.gorunur) {
					item.el.style.visibility = 'visible';
					item.gorunur = true;
				}
			}
		}

		// Gorunen etiketlerin kutularini koruyarak oda adi icin yer ara.
		if (METIN.etiketteAd && !mobil) {
			for (const item of etiketler) {
				if (!item.gorunur || !item.adW || !item.adH) continue;
				proj.copy(item.pos).project(camera);
				const sx = (proj.x * 0.5 + 0.5) * w;
				const sy = (-proj.y * 0.5 + 0.5) * h;
				for (const kayma of adKaymalari) {
					const cy = sy + kayma;
					if (!sigarMi(sx, cy, item.adW, item.adH, item.kutuIndex)) continue;
					if (kayma !== 0) {
						ndc.set(Math.round(sx) / w * 2 - 1, 1 - Math.round(cy) / h * 2);
						raycaster.setFromCamera(ndc, camera);
						if (!raycaster.ray.intersectPlane(odaDuzlemi, adMerkezi)) continue;
						const { oda } = item;
						if (adMerkezi.x < oda.x0 || adMerkezi.x > oda.x1 ||
							-adMerkezi.z < oda.y0 || -adMerkezi.z > oda.y1) continue;
					}
					const x0 = sx - item.adW * 0.5;
					const y0 = cy - item.adH * 0.5;
					yerlesen[item.kutuIndex] = [x0, y0, x0 + item.adW, y0 + item.adH];
					item.el.classList.remove('dar');
					item.dar = false;
					item.el.classList.add('adli');
					item.el.style.transform = `translate3d(${Math.round(sx)}px, ${Math.round(cy)}px, 0) translate(-50%, -50%)`;
					break;
				}
			}
		}
	}

	function etiketDurumGuncelle(odaId, yeniDurum) {
		for (let i = 0; i < etiketler.length; i++) {
			if (etiketler[i].oda.id === odaId) {
				etiketler[i].el.dataset.status = yeniDurum;
				break;
			}
		}
	}

	// Isin secimi (hover + tiklama)
	const raycaster = new THREE.Raycaster();
	const ndc = new THREE.Vector2();
	const odaMap = new Map(plan.odalar.map((o) => [o.id, o]));

	const aktifParmaklar = new Set();
	let cokluDokunus = false;
	let baslangicX = 0;
	let baslangicY = 0;
	let aktifPointerId = null;
	let suruklendi = false;

	function odaIsinla(clientX, clientY) {
		for (const item of etiketler) {
			if (!item.gorunur) continue;
			const { left, right, top, bottom } = item.el.getBoundingClientRect();
			if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) {
				return item.oda;
			}
		}
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return null;
		ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		raycaster.setFromCamera(ndc, camera);
		const hits = raycaster.intersectObjects(tiklanabilirOrtuler, false);
		if (hits.length === 0) return null;
		return odaMap.get(hits[0].object.userData.odaId) || null;
	}

	function onPointerDown(ev) {
		if (!etkin) return;
		if (ev.button !== 0 && ev.pointerType === 'mouse') return;
		aktifParmaklar.add(ev.pointerId);
		if (aktifParmaklar.size > 1) {
			cokluDokunus = true;
			suruklendi = true;
			aktifPointerId = null;
			return;
		}
		if (cokluDokunus) return;
		aktifPointerId = ev.pointerId;
		baslangicX = ev.clientX;
		baslangicY = ev.clientY;
		suruklendi = false;
	}

	function onPointerMove(ev) {
		if (!etkin) return;
		if (cokluDokunus) return;
		if (aktifPointerId === ev.pointerId) {
			if (Math.hypot(ev.clientX - baslangicX, ev.clientY - baslangicY) > 6) {
				suruklendi = true;
			}
		}
		if (ev.pointerType === 'mouse' && !hareketVar) {
			const oda = odaIsinla(ev.clientX, ev.clientY);
			sahne.vurguAyarla(oda ? oda.id : null);
			canvas.style.cursor = oda ? 'pointer' : 'grab';
		}
	}

	function onPointerUp(ev) {
		aktifParmaklar.delete(ev.pointerId);
		const cokluMu = cokluDokunus;
		if (aktifParmaklar.size === 0) {
			cokluDokunus = false;
		}
		if (!etkin) return;
		if (aktifPointerId !== ev.pointerId) return;
		aktifPointerId = null;
		if (cokluMu || suruklendi) return;

		const oda = odaIsinla(ev.clientX, ev.clientY);
		if (oda) {
			if (onOdaTikla) onOdaTikla(oda);
		} else if (onBosTikla) {
			onBosTikla();
		}
	}

	function onPointerCancel(ev) {
		aktifParmaklar.delete(ev.pointerId);
		if (aktifParmaklar.size === 0) {
			cokluDokunus = false;
		}
		if (aktifPointerId === ev.pointerId) {
			aktifPointerId = null;
		}
	}

	function onBlur() {
		aktifParmaklar.clear();
		cokluDokunus = false;
		aktifPointerId = null;
	}

	function onPointerLeave() {
		if (!etkin) return;
		sahne.vurguAyarla(null);
		canvas.style.cursor = '';
	}

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerCancel);
	canvas.addEventListener('pointerleave', onPointerLeave);
	window.addEventListener('blur', onBlur);

	function etkinlestir(acik) {
		etkin = acik;
		controls.enabled = acik;
		etiketKatmani.hidden = !acik;
		if (!acik) {
			kadrajGecis = null;
			aktifParmaklar.clear();
			cokluDokunus = false;
			aktifPointerId = null;
			sahne.vurguAyarla(null);
			canvas.style.cursor = '';
		} else {
			etiketleriGuncelle();
		}
	}

	function guncelle(simdi = performance.now()) {
		if (!etkin) return false;
		if (kadrajGecis) {
			const gecenMs = Math.max(0, simdi - kadrajGecis.basZaman);
			const t = Math.min(1, gecenMs / Math.max(10, kadrajGecis.sureMs));
			const e = easeInOutCubic(t);
			camera.position.lerpVectors(kadrajGecis.basPos, kadrajGecis.bitPos, e);
			controls.target.lerpVectors(kadrajGecis.basTarget, kadrajGecis.bitTarget, e);
			controls.target.y = 0;
			const yeniFov = kadrajGecis.basFov + (kadrajGecis.bitFov - kadrajGecis.basFov) * e;
			if (Math.abs(camera.fov - yeniFov) > 1e-4) {
				camera.fov = yeniFov;
				camera.updateProjectionMatrix();
			}
			camera.lookAt(controls.target);
			camera.updateMatrixWorld(true);
			if (t >= 1) {
				kadrajGecis = null;
				controls.update();
			}
			sahne.isaretleKirli();
			etiketleriGuncelle();
			return true;
		}
		const degisti = controls.update();
		if (degisti) {
			hedefiSinirla();
			sahne.isaretleKirli();
			etiketleriGuncelle();
		}
		return degisti;
	}

	function temizle() {
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		window.removeEventListener('blur', onBlur);
		controls.dispose();
	}

	return {
		controls,
		idealKadrajHesapla,
		kadrajUygula,
		kadrajaOtur,
		kadrajaGec,
		kosekler,
		etkinlestir,
		etiketleriGuncelle,
		etiketDurumGuncelle,
		guncelle,
		temizle,
	};
}
