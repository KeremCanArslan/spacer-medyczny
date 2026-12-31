/**
 * materialy.json tabanli Three.js malzemeleri, PMREM yansima haritasi ve
 * onBeforeCompile ozel golgelendirici yamasi (uKes + IBL diffuse kapatma / specular kisilma).
 */
import * as THREE from 'three';

function srgbToLinear(c) {
	return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * yansima.webp gorselini dogrusala cevirir, yansima_max ile carpar ve PMREM uretir.
 * HalfFloatType kullanilir (WebGL2 Chromium + WebKit guvenli).
 * @param {THREE.WebGLRenderer} renderer
 * @param {ImageBitmap|HTMLImageElement} img
 * @param {number} yansimaMax
 */
export function yansimaPmremKur(renderer, img, yansimaMax) {
	const w = img.width;
	const h = img.height;
	const tuval = document.createElement('canvas');
	tuval.width = w;
	tuval.height = h;
	const ctx = tuval.getContext('2d', { willReadFrequently: true });
	ctx.drawImage(img, 0, 0, w, h);
	const piksel = ctx.getImageData(0, 0, w, h).data;

	const olcek = typeof yansimaMax === 'number' && yansimaMax > 0 ? yansimaMax : 1.5;
	const halfVeri = new Uint16Array(w * h * 4);
	const bir = THREE.DataUtils.toHalfFloat(1.0);

	for (let i = 0; i < piksel.length; i += 4) {
		const r = srgbToLinear(piksel[i] / 255) * olcek;
		const g = srgbToLinear(piksel[i + 1] / 255) * olcek;
		const b = srgbToLinear(piksel[i + 2] / 255) * olcek;
		halfVeri[i] = THREE.DataUtils.toHalfFloat(r);
		halfVeri[i + 1] = THREE.DataUtils.toHalfFloat(g);
		halfVeri[i + 2] = THREE.DataUtils.toHalfFloat(b);
		halfVeri[i + 3] = bir;
	}

	const equirect = new THREE.DataTexture(
		halfVeri,
		w,
		h,
		THREE.RGBAFormat,
		THREE.HalfFloatType
	);
	equirect.mapping = THREE.EquirectangularReflectionMapping;
	equirect.colorSpace = THREE.LinearSRGBColorSpace;
	equirect.magFilter = THREE.LinearFilter;
	equirect.minFilter = THREE.LinearFilter;
	equirect.flipY = true;
	equirect.needsUpdate = true;

	const pmrem = new THREE.PMREMGenerator(renderer);
	pmrem.compileEquirectangularShader();
	const envRT = pmrem.fromEquirectangular(equirect);
	equirect.dispose();
	pmrem.dispose();
	return envRT;
}

function dokuOlustur(img, { srgb = true, tekrar = 1, anisotropy = 8, kanal = 0, sarmala = true } = {}) {
	const tex = new THREE.Texture(img);
	tex.flipY = false; // GLTF UV duzeni
	tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
	tex.channel = kanal;
	if (sarmala) {
		tex.wrapS = THREE.RepeatWrapping;
		tex.wrapT = THREE.RepeatWrapping;
		tex.repeat.set(tekrar, tekrar);
	} else {
		tex.wrapS = THREE.ClampToEdgeWrapping;
		tex.wrapT = THREE.ClampToEdgeWrapping;
	}
	tex.anisotropy = anisotropy;
	tex.needsUpdate = true;
	return tex;
}

/**
 * uKes kesit duzlemi + (isik haritali malzemelerde) IBL daginik isigi kapatip
 * aynasal yansimayi isik haritasinin parlakligiyla kisan onBeforeCompile yamasi.
 */
function golgelendiriciYama(mat, uKes, isikHaritali, ciecieMi = false) {
	mat.customProgramCacheKey = () =>
		(isikHaritali ? 'kat-lm-kes-v1' : ciecieMi ? 'kat-ciecie-kes-v1' : 'kat-kes-v1');
	mat.onBeforeCompile = (shader) => {
		shader.uniforms.uKes = uKes;

		const kesSatiri = ciecieMi
			? `if ( wpKes.y > uKes ) {
						float kesYukari = clamp( ( 3.0 - uKes ) / 0.3, 0.0, 1.0 ) * 0.015;
						wpKes.y = uKes + ( wpKes.y - uKes ) * 0.004 + kesYukari;
					}`
			: `if ( wpKes.y > uKes ) {
						wpKes.y = uKes + ( wpKes.y - uKes ) * 0.004;
					}`;

		shader.vertexShader =
			'uniform float uKes;\n' +
			shader.vertexShader
				.replace(
					'#include <project_vertex>',
					`
					vec4 wpKes = vec4( transformed, 1.0 );
					#ifdef USE_BATCHING
						wpKes = batchingMatrix * wpKes;
					#endif
					#ifdef USE_INSTANCING
						wpKes = instanceMatrix * wpKes;
					#endif
					wpKes = modelMatrix * wpKes;
					${kesSatiri}
					vec4 mvPosition = viewMatrix * wpKes;
					gl_Position = projectionMatrix * mvPosition;
					`
				)
				.replace(
					'#include <worldpos_vertex>',
					`
					#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
						vec4 worldPosition = wpKes;
					#endif
					`
				);

		if (isikHaritali) {
			shader.fragmentShader = shader.fragmentShader.replace(
				'#include <lights_fragment_maps>',
				`
				float katLmSpec = 1.0;
				#if defined( RE_IndirectDiffuse )
					#ifdef USE_LIGHTMAP
						vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
						vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
						irradiance += lightMapIrradiance;
						float lmParlaklik = dot( lightMapIrradiance, vec3( 0.2126, 0.7152, 0.0722 ) ) * 0.318309886;
						katLmSpec = clamp( lmParlaklik * 1.4, 0.0, 1.0 );
					#endif
					#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
						#ifndef USE_LIGHTMAP
							#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG )
								irradiance += getIBLIrradiance( geometryNormal );
							#endif
						#endif
					#endif
				#endif
				#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
					#ifdef USE_ANISOTROPY
						vec3 iblRadiance = getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
					#else
						vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
					#endif
					#ifdef USE_RETROREFLECTION
						#ifdef USE_ANISOTROPY
							vec3 retroIBLRadiance = getIBLAnisotropyRetroRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
						#else
							vec3 retroIBLRadiance = getIBLRetroRadiance( geometryViewDir, geometryNormal, material.roughness );
						#endif
						iblRadiance = mix( iblRadiance, retroIBLRadiance, saturate( material.retroreflectivity ) );
					#endif
					radiance += iblRadiance * katLmSpec;
					#ifdef USE_CLEARCOAT
						clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) * katLmSpec;
					#endif
				#endif
				`
			);
		}
	};
}

/**
 * Malzeme fabrikasi kurar.
 */
export function malzemeFabrikasiKur({
	renderer,
	materialy,
	isik,
	lmMimariImg,
	lmMobilyaImg,
	dokular,
	uKes,
}) {
	const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
	const lmIntensity = (isik.max ?? 2.0) * Math.PI;

	const lmMimari = dokuOlustur(lmMimariImg, {
		srgb: true,
		anisotropy: maxAniso,
		kanal: 1,
		sarmala: false,
	});
	const lmMobilya = dokuOlustur(lmMobilyaImg, {
		srgb: true,
		anisotropy: maxAniso,
		kanal: 1,
		sarmala: false,
	});

	const dokuOnbellek = new Map();
	const malzemeOnbellek = new Map();
	const tumKaynaklar = [lmMimari, lmMobilya];

	function dokuGetir(ad, olcek, srgb) {
		const anahtar = `${ad}|${olcek}|${srgb ? 's' : 'l'}`;
		if (dokuOnbellek.has(anahtar)) return dokuOnbellek.get(anahtar);
		const img = dokular.get(ad);
		if (!img) return null;
		const atlasMi = ad === 'tabliczki';
		const tekrar = atlasMi ? 1 : 1 / (olcek || 1);
		const tex = dokuOlustur(img, {
			srgb,
			tekrar,
			anisotropy: maxAniso,
			kanal: 0,
			sarmala: !atlasMi,
		});
		dokuOnbellek.set(anahtar, tex);
		tumKaynaklar.push(tex);
		return tex;
	}

	function malzemeAl(grup, ad) {
		const anahtar = `${grup}__${ad}`;
		if (malzemeOnbellek.has(anahtar)) return malzemeOnbellek.get(anahtar);

		const def = materialy[ad] || materialy.sciana || { kolor: '#f1ece2', chrop: 0.9, tip: 'lightmap' };
		const tip = def.tip || 'lightmap';
		let mat;

		if (ad === 'elewacja') {
			// Sabit Lambert aydinligi: isinim / PI = 1.37, AgX ve sRGB sonrasi yaklasik (199, 197, 192).
			mat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(def.kolor).multiplyScalar(1.37),
				side: THREE.FrontSide,
			});
			golgelendiriciYama(mat, uKes, false);
		} else if (tip === 'cam') {
			mat = new THREE.MeshStandardMaterial({
				color: new THREE.Color(def.kolor || '#dfe9e4'),
				roughness: def.chrop ?? 0.05,
				metalness: def.metal ?? 0.08,
				transparent: true,
				opacity: def.krycie ?? 0.12,
				depthWrite: false,
				side: THREE.DoubleSide,
				envMapIntensity: 1.25,
			});
			golgelendiriciYama(mat, uKes, false);
		} else if (tip === 'isik') {
			mat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(def.kolor || '#fff6e6').multiplyScalar(3.0),
				side: THREE.FrontSide,
			});
		} else if (tip === 'sabit') {
			mat = new THREE.MeshBasicMaterial({
				color: new THREE.Color(def.kolor || '#b9b1a2'),
				side: THREE.FrontSide,
			});
			golgelendiriciYama(mat, uKes, false, grup === 'ciecie');
		} else {
			const harita = def.doku ? dokuGetir(def.doku, def.olcek, true) : null;
			const normal = def.normal ? dokuGetir(def.normal, def.olcek, false) : null;
			const lm = grup === 'mobilya' ? lmMobilya : lmMimari;
			const chrop = def.chrop ?? 0.75;
			const metal = def.metal ?? 0.0;

			mat = new THREE.MeshStandardMaterial({
				color: new THREE.Color(def.kolor || '#f1ece2'),
				roughness: chrop,
				metalness: metal,
				envMapIntensity: metal === 0 && chrop >= 0.35 ? 0.35 : 1.0,
				map: harita,
				normalMap: normal,
				lightMap: lm,
				lightMapIntensity: lmIntensity,
				side: ad === 'lisc' ? THREE.DoubleSide : THREE.FrontSide,
			});
			golgelendiriciYama(mat, uKes, true);
		}

		malzemeOnbellek.set(anahtar, mat);
		tumKaynaklar.push(mat);
		return mat;
	}

	function temizle() {
		for (const k of tumKaynaklar) {
			if (k && typeof k.dispose === 'function') k.dispose();
		}
		malzemeOnbellek.clear();
		dokuOnbellek.clear();
	}

	return { malzemeAl, temizle };
}
