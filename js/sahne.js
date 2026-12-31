/**
 * WebGL2 sahnesi, GLB yerlesimi, Rzut 3D zemin duzlemi (otwor delikli + yumusak temas golgesi),
 * Spacer dis manzara kuresi (widok.webp) ve oda ortuleri / duvar tepesi konturlari.
 */
import * as THREE from 'three';
import { malzemeFabrikasiKur, yansimaPmremKur } from './malzeme.js';

export const DURUM_RENK = {
	wolne: '#5f8a63',
	rezerwacja: '#c4913c',
	'wynajęte': '#a4604b',
};

const ZEMIN_ARKAPLAN = new THREE.Color('#efebe2');

/**
 * Rzut 3D icin yumusak temas golgesi iceren zemin dokusu (40x28 m kat etrafinda).
 */
function temasGolgeDokusu(plan) {
	const w = 512;
	const h = 512;
	const cv = document.createElement('canvas');
	cv.width = w;
	cv.height = h;
	const ctx = cv.getContext('2d');

	ctx.fillStyle = '#efebe2';
	ctx.fillRect(0, 0, w, h);

	// Zemin duzlemi [-160..200] x [-188..160] (360x348 m); kat [0..40] x [-28..0]
	const minX = -160;
	const maxX = 200;
	const minZ = -188;
	const maxZ = 160;
	const spanX = maxX - minX;
	const spanZ = maxZ - minZ;

	const u0 = (0 - minX) / spanX;
	const u1 = (plan.kat.w - minX) / spanX;
	const v0 = (-plan.kat.d - minZ) / spanZ;
	const v1 = (0 - minZ) / spanZ;

	const rx = u0 * w;
	const rw = (u1 - u0) * w;
	const ry = (1 - v1) * h;
	const rh = (v1 - v0) * h;

	ctx.save();
	ctx.shadowColor = 'rgba(34, 48, 42, 0.24)';
	ctx.shadowBlur = 18;
	ctx.shadowOffsetX = 0;
	ctx.shadowOffsetY = 3;
	ctx.fillStyle = '#d4cdbf';
	ctx.fillRect(rx + 1, ry + 1, rw - 2, rh - 2);
	ctx.restore();

	const tex = new THREE.CanvasTexture(cv);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.needsUpdate = true;
	return tex;
}

/**
 * Kat altinda y = -0.42'de otwor delikli zemin duzlemi.
 */
function altZeminKur(plan) {
	const shape = new THREE.Shape();
	// 2B sekil (x, y) -> X ekseninde -90 derece donunce (x, 0, -y) olur
	shape.moveTo(-160, -160);
	shape.lineTo(200, -160);
	shape.lineTo(200, 188);
	shape.lineTo(-160, 188);
	shape.closePath();

	function delikEkle(x0, y0, x1, y1) {
		const delik = new THREE.Path();
		delik.moveTo(x0, y0);
		delik.lineTo(x1, y0);
		delik.lineTo(x1, y1);
		delik.lineTo(x0, y1);
		delik.closePath();
		shape.holes.push(delik);
	}

	const [ox0, oy0, ox1, oy1] = plan.otwor;
	delikEkle(ox0, oy0, ox1, oy1);

	for (const oda of plan.odalar) {
		if (oda.tur === 'schody') {
			const xOrta = 0.5 * (oda.x0 + oda.x1);
			delikEkle(xOrta, 23.76, oda.x1, oda.y1);
		}
	}

	const geo = new THREE.ShapeGeometry(shape, 1);
	const pos = geo.attributes.position;
	const uvs = new Float32Array(pos.count * 2);
	for (let i = 0; i < pos.count; i++) {
		const px = pos.getX(i);
		const py = pos.getY(i);
		uvs[i * 2] = (px + 160) / 360;
		uvs[i * 2 + 1] = 1 - (py + 160) / 348;
	}
	geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
	geo.rotateX(-Math.PI / 2);

	const tex = temasGolgeDokusu(plan);
	const mat = new THREE.MeshBasicMaterial({
		map: tex,
		depthWrite: true,
		toneMapped: false,
	});
	const mesh = new THREE.Mesh(geo, mat);
	mesh.position.y = -0.42;
	mesh.matrixAutoUpdate = false;
	mesh.updateMatrix();
	mesh.name = 'alt_zemin';
	return { mesh, geo, mat, tex };
}

/**
 * Spacer dis manzara kuresi (widok.webp, 1. kat hissi, onde cadde).
 */
function disManzaraKur(widokImg) {
	const tex = new THREE.Texture(widokImg);
	tex.flipY = false;
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.repeat.set(1, -1);
	tex.offset.set(0, 1);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.minFilter = THREE.LinearFilter;
	tex.magFilter = THREE.LinearFilter;
	tex.needsUpdate = true;

	const geo = new THREE.SphereGeometry(100, 48, 32);
	geo.scale(-1, 1, 1);

	const mat = new THREE.MeshBasicMaterial({
		color: new THREE.Color(2.6, 2.6, 2.6),
		map: tex,
		depthWrite: false,
		toneMapped: true,
	});
	const mesh = new THREE.Mesh(geo, mat);
	// 1. kat hissi: kure merkezi y=-2.0 m (goz 1.65 m -> 3.65 m yukaridan ufka bakis, R=100 m)
	mesh.position.set(20, -2.0, -14);
	// scale(-1,1,1) => lokal (cos 2pi*u, sin 2pi*u); rotY(ry) => u=((atan2(z,x)+ry)/2pi) mod 1; ry=0.35*2pi => +Z:0.60, -X:0.85, -Z:0.10
	mesh.rotation.y = 0.35 * Math.PI * 2;
	mesh.renderOrder = -10;
	mesh.visible = false;
	mesh.matrixAutoUpdate = false;
	mesh.updateMatrix();
	mesh.name = 'dis_manzara';
	return { mesh, geo, mat, tex };
}

/**
 * Oda dikdortgeni icin duvar tepesi kontur cercevesi (serit).
 */
function odaKonturGeometrisi(oda, kalinlik = 0.11) {
	const w = oda.x1 - oda.x0;
	const d = oda.y1 - oda.y0;
	const outer = new THREE.Shape();
	outer.moveTo(0, 0);
	outer.lineTo(w, 0);
	outer.lineTo(w, d);
	outer.lineTo(0, d);
	outer.closePath();

	const t = Math.min(kalinlik, w * 0.25, d * 0.25);
	const hole = new THREE.Path();
	hole.moveTo(t, t);
	hole.lineTo(w - t, t);
	hole.lineTo(w - t, d - t);
	hole.lineTo(t, d - t);
	hole.closePath();
	outer.holes.push(hole);

	const geo = new THREE.ShapeGeometry(outer, 1);
	geo.rotateX(-Math.PI / 2);
	return geo;
}

/**
 * Ana 3B sahne denetleyicisi.
 */
export async function sahneKur({ canvas, varliklar, onBaglamKaybi }) {
	const gl = canvas.getContext('webgl2', {
		antialias: true,
		alpha: false,
		powerPreference: 'high-performance',
	});
	if (!gl) {
		throw new Error('WEBGL2_YOK');
	}

	const renderer = new THREE.WebGLRenderer({
		canvas,
		context: gl,
		antialias: true,
		powerPreference: 'high-performance',
	});
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.setSize(window.innerWidth, window.innerHeight, false);
	renderer.toneMapping = THREE.AgXToneMapping;
	renderer.toneMappingExposure = varliklar.isik.pozlama ?? 1.0;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	renderer.shadowMap.enabled = false;

	canvas.addEventListener(
		'webglcontextlost',
		(ev) => {
			ev.preventDefault();
			if (onBaglamKaybi) onBaglamKaybi();
		},
		false
	);

	const scene = new THREE.Scene();
	scene.background = ZEMIN_ARKAPLAN;

	const camera = new THREE.PerspectiveCamera(
		42,
		window.innerWidth / Math.max(1, window.innerHeight),
		0.08,
		360
	);
	const kat = varliklar.plan.kat;
	const katKutusu = new THREE.Box3(
		new THREE.Vector3(0, -4.5, -kat.d),
		new THREE.Vector3(kat.w, 3.2, 0)
	);

	// Yansima PMREM (yalniz aynasal yansima icin)
	const envRT = yansimaPmremKur(
		renderer,
		varliklar.yansimaImg,
		varliklar.isik.yansima_max ?? varliklar.isik.max ?? 1.5
	);
	scene.environment = envRT.texture;

	// Paylasilan uKes uniformu
	const uKes = { value: 1.7 };

	const fabrika = malzemeFabrikasiKur({
		renderer,
		materialy: varliklar.materialy,
		isik: varliklar.isik,
		lmMimariImg: varliklar.lmMimariImg,
		lmMobilyaImg: varliklar.lmMobilyaImg,
		dokular: varliklar.dokular,
		uKes,
	});

	// GLB agacini dolas, malzemeleri materialy.json'dan ata, sufit grubunu ayir
	const sufitNesneleri = [];
	const modelKoku = varliklar.gltf.scene;
	modelKoku.traverse((obj) => {
		if (!obj.isMesh) return;
		const hamAd = obj.name || (obj.parent && obj.parent.name) || '';
		const parcalar = hamAd.split('__');
		const grup = parcalar[0] || 'mimari';
		const malzAd = parcalar.length > 1 ? parcalar.slice(1).join('__') : 'sciana';

		obj.material = fabrika.malzemeAl(grup, malzAd);
		obj.castShadow = false;
		obj.receiveShadow = false;
		obj.frustumCulled = true;
		obj.matrixAutoUpdate = false;
		obj.updateMatrix();

		if (grup === 'sufit') {
			obj.visible = false;
			sufitNesneleri.push(obj);
		}
	});
	modelKoku.matrixAutoUpdate = false;
	modelKoku.updateMatrix();
	scene.add(modelKoku);

	// Alt zemin (Rzut 3D) ve dis manzara (Spacer)
	const altZemin = altZeminKur(varliklar.plan);
	scene.add(altZemin.mesh);

	const disManzara = disManzaraKur(varliklar.widokImg);
	scene.add(disManzara.mesh);

	// Oda zemin ortuleri (lokal: surekli gorunur durum rengi; ortak: hover'da hafif vurgu)
	// ve duvar tepesi konturlari
	const ortuGrubu = new THREE.Group();
	ortuGrubu.name = 'oda_ortuleri';
	scene.add(ortuGrubu);

	const konturGrubu = new THREE.Group();
	konturGrubu.name = 'oda_konturlari';
	scene.add(konturGrubu);

	const odaOrtuleri = new Map();
	const odaKonturlari = new Map();
	const tiklanabilirOrtuler = [];

	for (const oda of varliklar.plan.odalar) {
		const w = oda.x1 - oda.x0;
		const d = oda.y1 - oda.y0;
		const geo = new THREE.PlaneGeometry(w, d);
		geo.rotateX(-Math.PI / 2);

		const lokalMi = oda.tur === 'lokal';
		const renk = lokalMi ? DURUM_RENK[oda.status] || DURUM_RENK.wolne : '#6f8a72';
		const mat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(renk),
			transparent: true,
			opacity: lokalMi ? 0.34 : 0.0,
			depthWrite: false,
		});
		const mesh = new THREE.Mesh(geo, mat);
		mesh.position.set(0.5 * (oda.x0 + oda.x1), 0.022, -0.5 * (oda.y0 + oda.y1));
		mesh.userData.odaId = oda.id;
		mesh.renderOrder = 2;
		mesh.matrixAutoUpdate = false;
		mesh.updateMatrix();
		ortuGrubu.add(mesh);
		odaOrtuleri.set(oda.id, mesh);
		tiklanabilirOrtuler.push(mesh);

		const kGeo = odaKonturGeometrisi(oda, 0.11);
		const kMat = new THREE.MeshBasicMaterial({
			color: new THREE.Color(lokalMi ? renk : '#22302a'),
			transparent: true,
			opacity: 0.92,
			depthWrite: false,
		});
		const kMesh = new THREE.Mesh(kGeo, kMat);
		kMesh.position.set(oda.x0, 1.73, -oda.y0);
		kMesh.visible = false;
		kMesh.renderOrder = 4;
		konturGrubu.add(kMesh);
		odaKonturlari.set(oda.id, kMesh);
	}

	// Ilk kare takilmasin diye golgelendiricileri onceden derle
	camera.position.set(20, 26, 16);
	camera.lookAt(20, 0, -14);
	await renderer.compileAsync(scene, camera);

	let kirli = true;
	let cizimSayisi = 0;
	let vurguluId = null;
	let seciliId = null;
	let rzutModu = true;
	const odaMap = new Map(varliklar.plan.odalar.map((o) => [o.id, o]));
	const durumMap = new Map(varliklar.plan.odalar.map((o) => [o.id, o.status]));

	function isaretleKirli() {
		kirli = true;
	}

	function sufitGoster(goster) {
		for (let i = 0; i < sufitNesneleri.length; i++) {
			sufitNesneleri[i].visible = goster;
		}
		kirli = true;
	}

	function uKesAyarla(deger) {
		if (uKes.value !== deger) {
			uKes.value = deger;
			const ky = Math.min(deger, 3.0) + 0.03;
			for (const km of odaKonturlari.values()) {
				km.position.y = ky;
			}
			kirli = true;
		}
	}

	function ortuleriGoster(goster) {
		ortuGrubu.visible = goster;
		konturGrubu.visible = goster;
		kirli = true;
	}

	function modGorunumuAyarla(rzutMu) {
		rzutModu = rzutMu;
		altZemin.mesh.visible = rzutMu;
		ortuGrubu.visible = rzutMu;
		konturGrubu.visible = rzutMu;
		disManzara.mesh.visible = !rzutMu;
		scene.background = rzutMu ? ZEMIN_ARKAPLAN : null;
		kirli = true;
	}

	function arkaPlanModu(rzutMu) {
		altZemin.mesh.visible = rzutMu;
		disManzara.mesh.visible = !rzutMu;
		scene.background = rzutMu ? ZEMIN_ARKAPLAN : null;
		kirli = true;
	}

	function ortuGuncelle(odaId) {
		const oda = odaMap.get(odaId);
		const mesh = odaOrtuleri.get(odaId);
		const kMesh = odaKonturlari.get(odaId);
		if (!oda || !mesh || !kMesh) return;

		const aktif = odaId === vurguluId || odaId === seciliId;
		if (oda.tur === 'lokal') {
			const st = durumMap.get(odaId) || oda.status;
			const renkHex = DURUM_RENK[st] || DURUM_RENK.wolne;
			mesh.material.color.set(renkHex);
			mesh.material.opacity = odaId === seciliId ? 0.52 : odaId === vurguluId ? 0.48 : 0.34;
			kMesh.material.color.set(odaId === seciliId ? '#22302a' : renkHex);
			kMesh.visible = aktif;
		} else {
			mesh.material.color.set('#6f8a72');
			mesh.material.opacity = aktif ? 0.24 : 0.0;
			kMesh.material.color.set('#22302a');
			kMesh.visible = aktif;
		}
		kirli = true;
	}

	function odaDurumAyarla(odaId, yeniDurum) {
		durumMap.set(odaId, yeniDurum);
		ortuGuncelle(odaId);
	}

	function vurguAyarla(odaId) {
		if (vurguluId === odaId) return;
		const eski = vurguluId;
		vurguluId = odaId;
		if (eski) ortuGuncelle(eski);
		if (odaId) ortuGuncelle(odaId);
	}

	function secimAyarla(odaId) {
		if (seciliId === odaId) return;
		const eski = seciliId;
		seciliId = odaId;
		if (eski) ortuGuncelle(eski);
		if (odaId) ortuGuncelle(odaId);
	}

	function boyutGuncelle(w, h) {
		if (w <= 0 || h <= 0) return;
		renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		renderer.setSize(w, h, false);
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		kirli = true;
	}

	function cizGerekirse(zorla = false) {
		if (!kirli && !zorla) return false;
		const near = THREE.MathUtils.clamp(0.3 * katKutusu.distanceToPoint(camera.position), 0.08, 40);
		if (near !== camera.near && (near === 0.08 || Math.abs(near - camera.near) > camera.near * 0.02)) {
			camera.near = near;
			camera.updateProjectionMatrix();
		}
		renderer.render(scene, camera);
		cizimSayisi += 1;
		kirli = false;
		return true;
	}

	const manzaraRay = new THREE.Raycaster();
	function manzaraU(yonX, yonZ) {
		const yon = new THREE.Vector3(yonX, 0, yonZ);
		if (yon.lengthSq() < 1e-12) return null;
		yon.normalize();
		disManzara.mesh.updateMatrixWorld(true);
		manzaraRay.set(disManzara.mesh.position, yon);
		const hits = manzaraRay.intersectObject(disManzara.mesh, false);
		if (hits.length === 0 || !hits[0].uv) return null;
		disManzara.tex.updateMatrix();
		const uv = hits[0].uv.clone();
		disManzara.tex.transformUv(uv);
		return ((uv.x % 1) + 1) % 1;
	}

	function temizle() {
		fabrika.temizle();
		envRT.dispose();
		altZemin.geo.dispose();
		altZemin.mat.dispose();
		altZemin.tex.dispose();
		disManzara.geo.dispose();
		disManzara.mat.dispose();
		disManzara.tex.dispose();
		for (const m of odaOrtuleri.values()) {
			m.geometry.dispose();
			m.material.dispose();
		}
		for (const m of odaKonturlari.values()) {
			m.geometry.dispose();
			m.material.dispose();
		}
		renderer.dispose();
	}

	return {
		renderer,
		scene,
		camera,
		uKes,
		modelKoku,
		tiklanabilirOrtuler,
		isaretleKirli,
		sufitGoster,
		uKesAyarla,
		ortuleriGoster,
		arkaPlanModu,
		modGorunumuAyarla,
		odaDurumAyarla,
		vurguAyarla,
		secimAyarla,
		boyutGuncelle,
		cizGerekirse,
		manzaraU,
		get cizimSayisi() {
			return cizimSayisi;
		},
		get rzutModu() {
			return rzutModu;
		},
		temizle,
	};
}
