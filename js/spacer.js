/**
 * Spacer (1.65 m goz yuksekliginde yuruyus) denetleyicisi:
 * Surukleyerek bakma (+/-60 deg), WASD + ok tuslari (1.6 m/sn, Shift 3 m/sn),
 * zemine tik/dokunusla A* yuruyusu, hedef/imlec halkalari ve 0.25 sn yumusak oda gecisi.
 */
import * as THREE from 'three';
import { GOZ_YUKSEKLIGI, TIKLAMA_MENZILI } from './kolizje.js';

const PITCH_SINIR = THREE.MathUtils.degToRad(60);
const YURU_HIZ = 1.6;
const KOS_HIZ = 3.0;
const BAKI_HASSASIYET_FARE = 0.0032;
const BAKI_HASSASIYET_DOKUNMA = 0.0042;

function aciFarki(hedef, mevcut) {
	let f = (hedef - mevcut) % (Math.PI * 2);
	if (f > Math.PI) f -= Math.PI * 2;
	if (f < -Math.PI) f += Math.PI * 2;
	return f;
}

function easeOutCubic(t) {
	return 1 - Math.pow(1 - t, 3);
}

/**
 * Spacer denetleyicisi kurar.
 */
export function spacerKur({
	sahne,
	plan,
	kolizje,
	canvas,
	onKonumDegisti,
	onIlkHareket,
	hareketAzaltMi,
}) {
	const { camera, scene } = sahne;
	let etkin = false;

	// Plan koordinatlarinda konum (x in [0..40], y in [0..28])
	let px = plan.start.x;
	let py = plan.start.y;
	let yaw = kolizje.yawHesapla(plan.start.x, plan.start.y, plan.start.patrzy[0], plan.start.patrzy[1]);
	let pitch = 0;

	// Tikla-yuru yolu
	let yol = [];
	let yolIlerlemesi = null;
	let yumusakGecis = null;

	// Zemin hedef ve imlec halkalari
	const hedefHalkaGeo = new THREE.RingGeometry(0.14, 0.2, 32);
	hedefHalkaGeo.rotateX(-Math.PI / 2);
	const hedefHalkaMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color('#6f8a72'),
		transparent: true,
		opacity: 0.85,
		depthWrite: false,
	});
	const hedefHalka = new THREE.Mesh(hedefHalkaGeo, hedefHalkaMat);
	hedefHalka.position.y = 0.025;
	hedefHalka.visible = false;
	hedefHalka.renderOrder = 6;
	scene.add(hedefHalka);

	const imlecHalkaGeo = new THREE.RingGeometry(0.1, 0.135, 28);
	imlecHalkaGeo.rotateX(-Math.PI / 2);
	const imlecHalkaMat = new THREE.MeshBasicMaterial({
		color: new THREE.Color('#22302a'),
		transparent: true,
		opacity: 0.45,
		depthWrite: false,
	});
	const imlecHalka = new THREE.Mesh(imlecHalkaGeo, imlecHalkaMat);
	imlecHalka.position.y = 0.024;
	imlecHalka.visible = false;
	imlecHalka.renderOrder = 5;
	scene.add(imlecHalka);

	// Klavye durumu
	const tuslar = new Set();

	function ilkHareketBildir() {
		if (onIlkHareket) onIlkHareket();
	}

	function fovHesapla() {
		const aspect = window.innerWidth / Math.max(1, window.innerHeight);
		return aspect < 0.8 ? 75 : 65;
	}

	function kamerayiUygula() {
		camera.position.set(px, GOZ_YUKSEKLIGI, -py);
		camera.rotation.order = 'YXZ';
		camera.rotation.y = yaw;
		camera.rotation.x = pitch;
		camera.rotation.z = 0;
		sahne.isaretleKirli();
		if (onKonumDegisti) {
			onKonumDegisti({ x: px, y: py, yaw, oda: kolizje.odaBul(px, py) });
		}
	}

	function konumaKur(x, y, yeniYaw, yeniPitch = 0) {
		px = x;
		py = y;
		yaw = yeniYaw;
		pitch = Math.max(-PITCH_SINIR, Math.min(PITCH_SINIR, yeniPitch));
		yol = [];
		yumusakGecis = null;
		hedefHalka.visible = false;
		if (etkin) {
			kamerayiUygula();
		}
	}

	/**
	 * Tek giris noktasi: kart, plan, liste ve baglanti burayi kullanir.
	 * Spacer icindeyken 0.25 sn yumusak gecis yapar (kisa kararma yok).
	 */
	function odayaGit(odaVeyaId) {
		return noktayaGit(kolizje.giris(odaVeyaId));
	}

	function noktayaGit(hedef) {
		const bitPitch = hedef.pitch ?? 0;
		yol = [];
		hedefHalka.visible = false;

		const sure = hareketAzaltMi && hareketAzaltMi() ? 0.1 : 0.25;
		yumusakGecis = {
			basX: px,
			basY: py,
			basYaw: yaw,
			basPitch: pitch,
			bitX: hedef.x,
			bitY: hedef.y,
			bitYaw: hedef.yaw,
			bitPitch,
			farkYaw: aciFarki(hedef.yaw, yaw),
			sure,
			gecen: 0,
		};
		sahne.isaretleKirli();
		return hedef;
	}

	// Zemin isin kesişimi (Y = 0 duzlemi)
	const raycaster = new THREE.Raycaster();
	const ndc = new THREE.Vector2();
	const zeminDuzlemi = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
	const kesisimNoktasi = new THREE.Vector3();
	const normal = new THREE.Vector3();
	const normalMatrisi = new THREE.Matrix3();

	function isinKur(clientX, clientY) {
		const rect = canvas.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) return false;
		ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
		ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
		if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) return false;
		camera.updateWorldMatrix(true, false);
		raycaster.setFromCamera(ndc, camera);
		return raycaster.ray.direction.y < -0.015;
	}

	function imlecNoktasiBul(clientX, clientY) {
		if (!isinKur(clientX, clientY)) return null;
		const hit = raycaster.ray.intersectPlane(zeminDuzlemi, kesisimNoktasi);
		if (!hit) return null;
		const tx = hit.x;
		const ty = -hit.z;
		if (tx < 0 || tx > plan.kat.w || ty < 0 || ty > plan.kat.d) return null;
		if (Math.hypot(tx - px, ty - py) > TIKLAMA_MENZILI) return null;

		return kolizje.imlecHedefi(px, py, tx, ty);
	}

	function tiklamaKarari(clientX, clientY) {
		const bos = { tur: null, nokta: null, hedef: null, yol: [] };
		if (!etkin || yumusakGecis || !scene.visible || !isinKur(clientX, clientY)) return bos;

		// Halkalar, ortuler, konturlar ve manzara GLB agacinin disinda.
		const nesneler = [];
		sahne.modelKoku.updateWorldMatrix(true, true);
		sahne.modelKoku.traverseVisible((obj) => {
			if (obj.isMesh && obj.material.visible) nesneler.push(obj);
		});
		const yon = raycaster.ray.direction;
		raycaster.near = camera.near;
		raycaster.far = Math.min(camera.far, TIKLAMA_MENZILI / Math.hypot(yon.x, yon.z));
		const [hit] = raycaster.intersectObjects(nesneler, false);
		if (!hit) return bos;

		const { x, y: yukseklik, z } = hit.point;
		const y = -z;
		normal.copy(hit.face.normal).applyNormalMatrix(normalMatrisi.getNormalMatrix(hit.object.matrixWorld));
		const ad = hit.object.name || hit.object.parent?.name || '';
		const yuzey = kolizje.yuzeyTuru(x, y, yukseklik, normal.y > 0.5, ad.split('__')[0]);
		const yatay = Math.hypot(normal.x, normal.z);
		if (yatay >= 0.5 && !yuzey.bitki) yuzey.normal = { x: normal.x / yatay, y: -normal.z / yatay };
		return { tur: yuzey.tur, nokta: { x, y, yukseklik }, ...kolizje.tiklamaYolu(px, py, x, y, yuzey) };
	}

	// Fare ve dokunma surukleme / zemine tiklama
	const aktifParmaklar = new Set();
	let cokluDokunus = false;
	let aktifPointerId = null;
	let sonX = 0;
	let sonY = 0;
	let basX = 0;
	let basY = 0;
	let suruklendi = false;

	function onPointerDown(ev) {
		if (!etkin) return;
		if (ev.pointerType === 'mouse' && ev.button !== 0) return;
		aktifParmaklar.add(ev.pointerId);
		if (aktifParmaklar.size > 1) {
			cokluDokunus = true;
			suruklendi = true;
			aktifPointerId = null;
			canvas.style.cursor = 'grab';
			return;
		}
		if (cokluDokunus) return;
		aktifPointerId = ev.pointerId;
		basX = sonX = ev.clientX;
		basY = sonY = ev.clientY;
		suruklendi = false;
		if (canvas.setPointerCapture) {
			canvas.setPointerCapture(ev.pointerId);
		}
		canvas.style.cursor = 'grabbing';
	}

	function onPointerMove(ev) {
		if (!etkin) return;
		if (cokluDokunus) return;
		if (aktifPointerId === ev.pointerId) {
			const dx = ev.clientX - sonX;
			const dy = ev.clientY - sonY;
			sonX = ev.clientX;
			sonY = ev.clientY;

			if (!suruklendi && Math.hypot(ev.clientX - basX, ev.clientY - basY) > 6) {
				suruklendi = true;
				imlecHalka.visible = false;
				ilkHareketBildir();
			}

			if (suruklendi && !yumusakGecis) {
				const hass = ev.pointerType === 'touch' ? BAKI_HASSASIYET_DOKUNMA : BAKI_HASSASIYET_FARE;
				// Surukleyerek bakma aktif yuruyus yolunu IPTAL ETMEZ
				yaw += dx * hass;
				pitch = Math.max(-PITCH_SINIR, Math.min(PITCH_SINIR, pitch + dy * hass));
				kamerayiUygula();
			}
			return;
		}

		// Fareyle zemine bakarken ince halka goster
		if (ev.pointerType === 'mouse') {
			const p = imlecNoktasiBul(ev.clientX, ev.clientY);
			if (p && !kolizje.carpiyorMu(p.x, p.y)) {
				imlecHalka.position.set(p.x, 0.024, -p.y);
				if (!imlecHalka.visible) imlecHalka.visible = true;
				canvas.style.cursor = 'pointer';
				sahne.isaretleKirli();
			} else {
				if (imlecHalka.visible) {
					imlecHalka.visible = false;
					sahne.isaretleKirli();
				}
				canvas.style.cursor = 'grab';
			}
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
		canvas.style.cursor = 'grab';

		if (cokluMu || suruklendi || yumusakGecis) return;

		const karar = tiklamaKarari(ev.clientX, ev.clientY);
		if (imlecHalka.visible) {
			imlecHalka.visible = false;
			sahne.isaretleKirli();
		}
		if (karar.yol.length) {
			yol = karar.yol;
			hedefHalka.position.set(karar.hedef.x, 0.025, -karar.hedef.y);
			hedefHalka.visible = true;
			ilkHareketBildir();
			sahne.isaretleKirli();
		}
	}

	function onPointerCancel(ev) {
		aktifParmaklar.delete(ev.pointerId);
		if (aktifParmaklar.size === 0) {
			cokluDokunus = false;
		}
		if (aktifPointerId === ev.pointerId) {
			aktifPointerId = null;
			canvas.style.cursor = '';
		}
	}

	function onPointerLeave() {
		if (!etkin) return;
		if (imlecHalka.visible) {
			imlecHalka.visible = false;
			sahne.isaretleKirli();
		}
	}

	const HAREKET_TUSLARI = new Set([
		'KeyW', 'KeyA', 'KeyS', 'KeyD',
		'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
	]);

	function formOdaktaMi(ev) {
		const t = ev.target;
		return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
	}

	function onKeyDown(ev) {
		if (!etkin || formOdaktaMi(ev)) return;
		if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
		if (HAREKET_TUSLARI.has(ev.code) || ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
			tuslar.add(ev.code);
			if (HAREKET_TUSLARI.has(ev.code)) {
				ev.preventDefault();
				// Klavye aktif tikla-yuru yolunu iptal eder (yumusakGecis bitene kadar bekler)
				if (yol.length > 0) {
					yol = [];
					hedefHalka.visible = false;
					sahne.isaretleKirli();
				}
				ilkHareketBildir();
			}
		}
	}

	function onKeyUp(ev) {
		if (ev.key === 'Meta' || ev.code === 'MetaLeft' || ev.code === 'MetaRight') {
			tuslar.clear();
			return;
		}
		tuslar.delete(ev.code);
	}

	function onBlur() {
		tuslar.clear();
		aktifParmaklar.clear();
		cokluDokunus = false;
		aktifPointerId = null;
	}

	function onVisibilityChange() {
		if (document.hidden) onBlur();
	}

	canvas.addEventListener('pointerdown', onPointerDown);
	canvas.addEventListener('pointermove', onPointerMove);
	canvas.addEventListener('pointerup', onPointerUp);
	canvas.addEventListener('pointercancel', onPointerCancel);
	canvas.addEventListener('pointerleave', onPointerLeave);
	window.addEventListener('keydown', onKeyDown);
	window.addEventListener('keyup', onKeyUp);
	window.addEventListener('blur', onBlur);
	document.addEventListener('visibilitychange', onVisibilityChange);

	function etkinlestir(acik) {
		etkin = acik;
		if (acik) {
			camera.fov = fovHesapla();
			camera.updateProjectionMatrix();
			kamerayiUygula();
			canvas.style.cursor = 'grab';
		} else {
			tuslar.clear();
			yol = [];
			yumusakGecis = null;
			aktifParmaklar.clear();
			cokluDokunus = false;
			aktifPointerId = null;
			hedefHalka.visible = false;
			imlecHalka.visible = false;
			canvas.style.cursor = '';
		}
	}

	function boyutGuncelle() {
		if (!etkin) return;
		camera.fov = fovHesapla();
		camera.updateProjectionMatrix();
		sahne.isaretleKirli();
	}

	/**
	 * Deneme kancasi icin dogrudan adim (Three.js ekseninde dx, dz).
	 */
	function yuru(dx, dz) {
		if (yumusakGecis) {
			return { x: px, y: GOZ_YUKSEKLIGI, z: -py, carpti: false };
		}
		yol = [];
		hedefHalka.visible = false;
		const sonuc = kolizje.yuruAdim(px, py, dx, -dz);
		px = sonuc.x;
		py = sonuc.y;
		if (etkin) {
			kamerayiUygula();
		}
		return { x: px, y: GOZ_YUKSEKLIGI, z: -py, carpti: sonuc.carpti };
	}

	function guncelle(dt) {
		if (!etkin) return false;

		if (yumusakGecis) {
			yumusakGecis.gecen += dt;
			const t = Math.min(1, yumusakGecis.gecen / Math.max(0.01, yumusakGecis.sure));
			if (t >= 1) {
				px = yumusakGecis.bitX;
				py = yumusakGecis.bitY;
				yaw = yumusakGecis.bitYaw;
				pitch = yumusakGecis.bitPitch;
				yumusakGecis = null;
			} else {
				const e = easeOutCubic(t);
				px = yumusakGecis.basX + (yumusakGecis.bitX - yumusakGecis.basX) * e;
				py = yumusakGecis.basY + (yumusakGecis.bitY - yumusakGecis.basY) * e;
				yaw = yumusakGecis.basYaw + yumusakGecis.farkYaw * e;
				pitch = yumusakGecis.basPitch + (yumusakGecis.bitPitch - yumusakGecis.basPitch) * e;
			}
			kamerayiUygula();
			return true;
		}

		let ileri = 0;
		let saga = 0;
		if (tuslar.has('KeyW') || tuslar.has('ArrowUp')) ileri += 1;
		if (tuslar.has('KeyS') || tuslar.has('ArrowDown')) ileri -= 1;
		if (tuslar.has('KeyD') || tuslar.has('ArrowRight')) saga += 1;
		if (tuslar.has('KeyA') || tuslar.has('ArrowLeft')) saga -= 1;

		if (ileri !== 0 || saga !== 0) {
			const hiz = tuslar.has('ShiftLeft') || tuslar.has('ShiftRight') ? KOS_HIZ : YURU_HIZ;
			const boy = Math.hypot(ileri, saga);
			const f = ileri / boy;
			const r = saga / boy;

			// Three.js kamera ileri vektoru: (-sin(yaw), 0, -cos(yaw)) -> plan (dx = -sin(yaw), dy = cos(yaw))
			// Kamera sag vektoru: (cos(yaw), 0, -sin(yaw)) -> plan (dx = cos(yaw), dy = sin(yaw))
			const s = Math.sin(yaw);
			const c = Math.cos(yaw);
			const dx = (-s * f + c * r) * hiz * dt;
			const dy = (c * f + s * r) * hiz * dt;

			const sonuc = kolizje.yuruAdim(px, py, dx, dy);
			if (Math.hypot(sonuc.x - px, sonuc.y - py) > 1e-6) {
				px = sonuc.x;
				py = sonuc.y;
				kamerayiUygula();
				return true;
			}
			return false;
		}

		if (yol.length > 0) {
			let kalanMesafe = YURU_HIZ * dt;
			let hareketEtti = false;

			while (yol.length > 0 && kalanMesafe > 1e-4) {
				const hedef = yol[0];
				const vx = hedef.x - px;
				const vy = hedef.y - py;
				const d = Math.hypot(vx, vy);
				// Ara dugumlerde erken donup koseyi kesme.
				const tolerans = yol.length === 1 ? 0.02 : 1e-4;
				if (d < tolerans) {
					yol.shift();
					continue;
				}
				const adim = Math.min(d, kalanMesafe);
				const esik = Math.min(1e-4, adim * 0.1);
				let sonuc = kolizje.yuruAdim(px, py, (vx / d) * adim, (vy / d) * adim);
				let giden = Math.hypot(sonuc.x - px, sonuc.y - py);
				// Dar gecitte dugumun ekseninden ufak bir sapma ilerlemeyi durdurabilir.
				const xBaskin = Math.abs(vx) > Math.abs(vy);
				const sapma = Math.abs(xBaskin ? vy : vx);
				if (sonuc.carpti && giden < esik && sapma > 0 && sapma <= esik) {
					const uzunAdim = adim - sapma;
					const hizali = kolizje.yuruAdim(px, py,
						xBaskin ? Math.sign(vx) * uzunAdim : vx,
						xBaskin ? vy : Math.sign(vy) * uzunAdim);
					if (Math.hypot(hedef.x - hizali.x, hedef.y - hizali.y) < d - esik) {
						sonuc = hizali;
						giden = Math.hypot(sonuc.x - px, sonuc.y - py);
					}
				}
				if (giden < esik) break;
				px = sonuc.x;
				py = sonuc.y;
				hareketEtti = true;
				kalanMesafe -= giden;
				if (Math.hypot(hedef.x - px, hedef.y - py) < tolerans) {
					yol.shift();
				}
			}

			if (yol.length > 0) {
				const hedef = yol[0];
				const mesafe = Math.hypot(hedef.x - px, hedef.y - py);
				if (yolIlerlemesi?.hedef !== hedef) {
					yolIlerlemesi = { hedef, mesafe, sure: 0 };
				} else if (yolIlerlemesi.mesafe - mesafe >= 1e-4) {
					yolIlerlemesi.mesafe = mesafe;
					yolIlerlemesi.sure = 0;
				} else {
					yolIlerlemesi.sure += dt;
					if (yolIlerlemesi.sure >= 0.25) yol = [];
				}
			}

			if (yol.length === 0) {
				yolIlerlemesi = null;
				hedefHalka.visible = false;
			}
			if (hareketEtti || !hedefHalka.visible) {
				kamerayiUygula();
				return true;
			}
		}

		return false;
	}

	function konumGetir() {
		return {
			x: px,
			y: GOZ_YUKSEKLIGI,
			z: -py,
			planX: px,
			planY: py,
			yaw,
			pitch,
			oda: kolizje.odaBul(px, py),
		};
	}

	function temizle() {
		canvas.removeEventListener('pointerdown', onPointerDown);
		canvas.removeEventListener('pointermove', onPointerMove);
		canvas.removeEventListener('pointerup', onPointerUp);
		canvas.removeEventListener('pointercancel', onPointerCancel);
		canvas.removeEventListener('pointerleave', onPointerLeave);
		window.removeEventListener('keydown', onKeyDown);
		window.removeEventListener('keyup', onKeyUp);
		window.removeEventListener('blur', onBlur);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		hedefHalkaGeo.dispose();
		hedefHalkaMat.dispose();
		imlecHalkaGeo.dispose();
		imlecHalkaMat.dispose();
	}

	return {
		etkinlestir,
		boyutGuncelle,
		fovHesapla,
		konumaKur,
		odayaGit,
		noktayaGit,
		tiklamaKarari,
		yuru,
		guncelle,
		konumGetir,
		temizle,
	};
}
