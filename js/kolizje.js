/**
 * 2B carpisma, 0.1 m izgara uzerinde A* yol bulma, kose duzlestirme ve giris(oda).
 * Tum hesaplar plan.json metre eksenindedir: x in [0, 40], y in [0, 28].
 * Three.js donusumu: X = plan.x, Z = -plan.y.
 */

export const GOZ_YUKSEKLIGI = 1.65;
export const OYUNCU_YARICAPI = 0.25;
export const TIKLAMA_MENZILI = 35;
const IZGARA_ADIM = 0.1;
const ALT_ADIM = 0.1;
const EPS = 1e-5;
const DUVAR_PAYI = 1;
const CAM_PAYI = 0.35;

function dikdortgende(x, y, r, pay = 0) {
	return x >= r[0] - pay && x <= r[2] + pay && y >= r[1] - pay && y <= r[3] + pay;
}

/**
 * Bir 2B dikdortgenden delik dikdortgenlerini cikarir.
 * @param {[number,number,number,number]} rect
 * @param {Array<[number,number,number,number]>} holes
 */
function dikdortgenCikar(rect, holes) {
	let parcalar = [rect];
	for (let h = 0; h < holes.length; h++) {
		const [hx0, hy0, hx1, hy1] = holes[h];
		const sonraki = [];
		for (let i = 0; i < parcalar.length; i++) {
			const [x0, y0, x1, y1] = parcalar[i];
			const ix0 = Math.max(x0, hx0);
			const iy0 = Math.max(y0, hy0);
			const ix1 = Math.min(x1, hx1);
			const iy1 = Math.min(y1, hy1);
			if (ix1 <= ix0 + EPS || iy1 <= iy0 + EPS) {
				sonraki.push(parcalar[i]);
				continue;
			}
			if (y0 < iy0 - EPS) sonraki.push([x0, y0, x1, iy0]);
			if (iy1 < y1 - EPS) sonraki.push([x0, iy1, x1, y1]);
			if (x0 < ix0 - EPS) sonraki.push([x0, iy0, ix0, iy1]);
			if (ix1 < x1 - EPS) sonraki.push([ix1, iy0, x1, iy1]);
		}
		parcalar = sonraki;
	}
	return parcalar;
}

class MinHeap {
	constructor() {
		this.arr = [];
	}
	get size() {
		return this.arr.length;
	}
	push(node) {
		const arr = this.arr;
		arr.push(node);
		let i = arr.length - 1;
		while (i > 0) {
			const p = (i - 1) >> 1;
			if (arr[p].f <= arr[i].f) break;
			const tmp = arr[p];
			arr[p] = arr[i];
			arr[i] = tmp;
			i = p;
		}
	}
	pop() {
		const arr = this.arr;
		const top = arr[0];
		const last = arr.pop();
		if (arr.length > 0) {
			arr[0] = last;
			let i = 0;
			const n = arr.length;
			while (true) {
				const l = (i << 1) + 1;
				const r = l + 1;
				let m = i;
				if (l < n && arr[l].f < arr[m].f) m = l;
				if (r < n && arr[r].f < arr[m].f) m = r;
				if (m === i) break;
				const tmp = arr[i];
				arr[i] = arr[m];
				arr[m] = tmp;
				i = m;
			}
		}
		return top;
	}
}

/**
 * Plan verisinden carpisma, yol bulma ve oda giris motoru kurar.
 * @param {object} plan
 */
export function kolizjeKur(plan) {
	const katW = plan.kat.w;
	const katD = plan.kat.d;

	/** @type {Array<[number,number,number,number]>} */
	const aabbEngeller = [];
	/** @type {Array<{cx:number,cy:number,hx:number,hy:number,cos:number,sin:number,minX:number,minY:number,maxX:number,maxY:number}>} */
	const obbEngeller = [];
	/** @type {Array<[number,number,number,number]>} */
	const duvarEngeller = [];
	const camEngeller = [];

	const kapiDelikleri = plan.kapilar.map((k) => {
		const r = k.rect;
		return [r[0] - 0.005, r[1] - 0.005, r[2] + 0.005, r[3] + 0.005];
	});

	// 1. Duvarlar (kapi bosluklari dusulur)
	for (const d of plan.duvarlar) {
		for (const p of dikdortgenCikar(d, kapiDelikleri)) {
			aabbEngeller.push(p);
			duvarEngeller.push(p);
		}
	}

	// 2. Camlar (fasada ve scianka; kapi bosluklari dusulur)
	for (const c of plan.camlar) {
		for (const p of dikdortgenCikar(c.rect, kapiDelikleri)) {
			aabbEngeller.push(p);
			camEngeller.push(p);
		}
	}

	// 3. Kolonlar
	for (const k of plan.kolonlar) {
		aabbEngeller.push(k);
		duvarEngeller.push(k);
	}

	// 4. Kapi kanatlari
	const kanatlar = plan.kapilar.filter((k) => k.kanat).map((k) => k.kanat);
	aabbEngeller.push(...kanatlar);

	// 5. Otwor (yuruyen merdiven boslugu) ve winda kapisi + kabini
	aabbEngeller.push(plan.otwor);
	aabbEngeller.push(plan.winda.kapi);
	aabbEngeller.push(plan.winda.kabina);
	const duvarCamEngeller = [...duvarEngeller, ...camEngeller];
	const planEngeller = [...duvarCamEngeller, plan.otwor, plan.winda.kapi, plan.winda.kabina];
	const imlecDuvarlari = [...duvarEngeller, ...kanatlar, plan.winda.kapi];

	// 6. Merdiven kovalarinda y > 23.85
	for (const oda of plan.odalar) {
		if (oda.tur === 'schody') {
			aabbEngeller.push([oda.x0, 23.85, oda.x1, oda.y1]);
		}
	}

	// 7. Mobilya (engel === true)
	for (const m of plan.mobilya) {
		if (!m.engel) continue;
		const rot = ((m.rot || 0) % 360 + 360) % 360;
		if (rot % 90 === 0) {
			aabbEngeller.push(m.rect);
		} else {
			const rad = (rot * Math.PI) / 180;
			const cos = Math.cos(rad);
			const sin = Math.sin(rad);
			const hx = m.w * 0.5;
			const hy = m.d * 0.5;
			const ex = Math.abs(hx * cos) + Math.abs(hy * sin);
			const ey = Math.abs(hx * sin) + Math.abs(hy * cos);
			obbEngeller.push({
				cx: m.x,
				cy: m.y,
				hx,
				hy,
				cos,
				sin,
				minX: m.x - ex,
				minY: m.y - ey,
				maxX: m.x + ex,
				maxY: m.y + ey,
			});
		}
	}

	// Uzamsal kovalar (2 m x 2 m) ile hizli carpisma sorgusu
	const kovaBoy = 2.0;
	const kovaW = Math.ceil(katW / kovaBoy);
	const kovaH = Math.ceil(katD / kovaBoy);
	const aabbKova = Array.from({ length: kovaW * kovaH }, () => []);
	const obbKova = Array.from({ length: kovaW * kovaH }, () => []);

	function kovaEkle(tablo, minX, minY, maxX, maxY, nesne) {
		const ix0 = Math.max(0, Math.floor((minX - 0.5) / kovaBoy));
		const iy0 = Math.max(0, Math.floor((minY - 0.5) / kovaBoy));
		const ix1 = Math.min(kovaW - 1, Math.floor((maxX + 0.5) / kovaBoy));
		const iy1 = Math.min(kovaH - 1, Math.floor((maxY + 0.5) / kovaBoy));
		for (let iy = iy0; iy <= iy1; iy++) {
			for (let ix = ix0; ix <= ix1; ix++) {
				tablo[iy * kovaW + ix].push(nesne);
			}
		}
	}

	for (const r of aabbEngeller) {
		kovaEkle(aabbKova, r[0], r[1], r[2], r[3], r);
	}
	for (const o of obbEngeller) {
		kovaEkle(obbKova, o.minX, o.minY, o.maxX, o.maxY, o);
	}

	function kovaIndeks(x, y) {
		const ix = Math.max(0, Math.min(kovaW - 1, Math.floor(x / kovaBoy)));
		const iy = Math.max(0, Math.min(kovaH - 1, Math.floor(y / kovaBoy)));
		return iy * kovaW + ix;
	}

	/**
	 * (x, y) merkezli r yaricapli daire herhangi bir engele carpiyor mu?
	 */
	function carpiyorMu(x, y, r = OYUNCU_YARICAPI) {
		if (x < r || x > katW - r || y < r || y > katD - r) return true;
		const r2 = r * r;
		const ki = kovaIndeks(x, y);

		const aabbs = aabbKova[ki];
		for (let i = 0; i < aabbs.length; i++) {
			const b = aabbs[i];
			const cx = x < b[0] ? b[0] : x > b[2] ? b[2] : x;
			const cy = y < b[1] ? b[1] : y > b[3] ? b[3] : y;
			const dx = x - cx;
			const dy = y - cy;
			if (dx * dx + dy * dy < r2 - 1e-8) return true;
		}

		const obbs = obbKova[ki];
		for (let i = 0; i < obbs.length; i++) {
			const o = obbs[i];
			if (x + r < o.minX || x - r > o.maxX || y + r < o.minY || y - r > o.maxY) continue;
			const vx = x - o.cx;
			const vy = y - o.cy;
			const lx = vx * o.cos + vy * o.sin;
			const ly = -vx * o.sin + vy * o.cos;
			const cx = lx < -o.hx ? -o.hx : lx > o.hx ? o.hx : lx;
			const cy = ly < -o.hy ? -o.hy : ly > o.hy ? o.hy : ly;
			const dx = lx - cx;
			const dy = ly - cy;
			if (dx * dx + dy * dy < r2 - 1e-8) return true;
		}

		return false;
	}

	/**
	 * Daireyi (x, y) etrafindaki engellerden yumusak itme (kose takilmasini azaltir).
	 */
	function itmeCoz(x, y, r = OYUNCU_YARICAPI) {
		let px = Math.max(r, Math.min(katW - r, x));
		let py = Math.max(r, Math.min(katD - r, y));
		for (let iter = 0; iter < 3; iter++) {
			const ki = kovaIndeks(px, py);
			let degisti = false;
			const aabbs = aabbKova[ki];
			for (let i = 0; i < aabbs.length; i++) {
				const b = aabbs[i];
				const cx = px < b[0] ? b[0] : px > b[2] ? b[2] : px;
				const cy = py < b[1] ? b[1] : py > b[3] ? b[3] : py;
				const dx = px - cx;
				const dy = py - cy;
				const d2 = dx * dx + dy * dy;
				if (d2 < r * r && d2 > 1e-12) {
					const d = Math.sqrt(d2);
					const it = r - d + 1e-4;
					px += (dx / d) * it;
					py += (dy / d) * it;
					degisti = true;
				}
			}
			const obbs = obbKova[ki];
			for (let i = 0; i < obbs.length; i++) {
				const o = obbs[i];
				const vx = px - o.cx;
				const vy = py - o.cy;
				const lx = vx * o.cos + vy * o.sin;
				const ly = -vx * o.sin + vy * o.cos;
				const cx = lx < -o.hx ? -o.hx : lx > o.hx ? o.hx : lx;
				const cy = ly < -o.hy ? -o.hy : ly > o.hy ? o.hy : ly;
				const dx = lx - cx;
				const dy = ly - cy;
				const d2 = dx * dx + dy * dy;
				if (d2 < r * r && d2 > 1e-12) {
					const d = Math.sqrt(d2);
					const it = r - d + 1e-4;
					const nxL = dx / d;
					const nyL = dy / d;
					px += (nxL * o.cos - nyL * o.sin) * it;
					py += (nxL * o.sin + nyL * o.cos) * it;
					degisti = true;
				}
			}
			if (!degisti) break;
		}
		return [px, py];
	}

	/**
	 * (x, y) noktasindan (dx, dy) kadar adim adim, eksen kaydirmali ve tunellemesiz yuru.
	 */
	function yuruAdim(x, y, dx, dy) {
		const mesafe = Math.hypot(dx, dy);
		if (mesafe < 1e-7) return { x, y, carpti: false };

		const parcaSayisi = Math.max(1, Math.ceil(mesafe / ALT_ADIM));
		const sx = dx / parcaSayisi;
		const sy = dy / parcaSayisi;

		let cx = x;
		let cy = y;
		let carpti = false;

		for (let i = 0; i < parcaSayisi; i++) {
			const nx = cx + sx;
			const ny = cy + sy;
			if (!carpiyorMu(nx, ny)) {
				cx = nx;
				cy = ny;
				continue;
			}
			carpti = true;
			// Once itme ile yumusak kaydirma dene
			const [px, py] = itmeCoz(nx, ny);
			if (!carpiyorMu(px, py) && Math.hypot(px - cx, py - cy) <= ALT_ADIM * 1.5) {
				cx = px;
				cy = py;
				continue;
			}
			// Eksen kaydirma: once X sonra Y
			if (Math.abs(sx) > 1e-7 && !carpiyorMu(cx + sx, cy)) {
				cx += sx;
			}
			if (Math.abs(sy) > 1e-7 && !carpiyorMu(cx, cy + sy)) {
				cy += sy;
			}
		}

		return { x: cx, y: cy, carpti };
	}

	/**
	 * Iki nokta arasindaki dogru parcasinda duvar/cam kesiyor mu?
	 * Kesisim varsa ilk kesisim parametresi t in [0, 1], yoksa null doner.
	 */
	function ilkKesisim(x0, y0, x1, y1, engeller, kosul = null, normal = null) {
		const dx = x1 - x0;
		const dy = y1 - y0;
		let enKucukT = null;

		for (const b of engeller) {
			if (kosul && !kosul(b)) continue;
			let tMin = 0;
			let tMax = 1;
			let xYuzu = true;
			if (Math.abs(dx) < 1e-9) {
				if (x0 < b[0] || x0 > b[2]) continue;
			} else {
				const inv = 1 / dx;
				let t1 = (b[0] - x0) * inv;
				let t2 = (b[2] - x0) * inv;
				if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
				tMin = Math.max(tMin, t1);
				tMax = Math.min(tMax, t2);
				if (tMin > tMax) continue;
			}
			if (Math.abs(dy) < 1e-9) {
				if (y0 < b[1] || y0 > b[3]) continue;
			} else {
				const inv = 1 / dy;
				let t1 = (b[1] - y0) * inv;
				let t2 = (b[3] - y0) * inv;
				if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
				xYuzu = tMin >= t1;
				tMin = Math.max(tMin, t1);
				tMax = Math.min(tMax, t2);
				if (tMin > tMax) continue;
			}
			if (enKucukT === null || tMin < enKucukT) {
				enKucukT = tMin;
				if (normal) {
					normal.x = xYuzu ? -Math.sign(dx) : 0;
					normal.y = xYuzu ? 0 : -Math.sign(dy);
				}
			}
		}
		return enKucukT;
	}

	function duvarKesisimi(x0, y0, x1, y1) {
		return ilkKesisim(x0, y0, x1, y1, planEngeller);
	}

	/**
	 * Iki nokta arasinda tam genislikte (OYUNCU_YARICAPI) engelsiz hat var mi?
	 */
	function temizHat(x0, y0, x1, y1, alan = undefined) {
		const dist = Math.hypot(x1 - x0, y1 - y0);
		const n = Math.max(2, Math.ceil(dist / 0.08));
		for (let i = 1; i <= n; i++) {
			const t = i / n;
			const x = x0 + (x1 - x0) * t;
			const y = y0 + (y1 - y0) * t;
			if (carpiyorMu(x, y) || (alan !== undefined && odaBul(x, y) !== alan)) return false;
		}
		return true;
	}

	// 0.1 m yuruyus izgarasi (400 x 280)
	const gw = Math.round(katW / IZGARA_ADIM);
	const gh = Math.round(katD / IZGARA_ADIM);
	const bos = new Uint8Array(gw * gh);

	function hucreX(ix) { return (ix + 0.5) * IZGARA_ADIM; }
	function hucreY(iy) { return (iy + 0.5) * IZGARA_ADIM; }
	function posToGrid(x, y) {
		const ix = Math.max(0, Math.min(gw - 1, Math.floor(x / IZGARA_ADIM)));
		const iy = Math.max(0, Math.min(gh - 1, Math.floor(y / IZGARA_ADIM)));
		return [ix, iy];
	}

	for (let iy = 0; iy < gh; iy++) {
		const py = hucreY(iy);
		for (let ix = 0; ix < gw; ix++) {
			const px = hucreX(ix);
			bos[iy * gw + ix] = carpiyorMu(px, py) ? 0 : 1;
		}
	}

	// plan.start'tan yuruyerek erisilebilir hucreler (BFS)
	const erisilebilir = new Uint8Array(gw * gh);
	function enYakinBosHucre(x, y, sadeceErisilebilir = false, kosul = null, maxR = 60) {
		const [sx, sy] = posToGrid(x, y);
		const kayma = Math.max(Math.abs(x - hucreX(sx)), Math.abs(y - hucreY(sy)));
		let enIyi = null;
		let enIyiD2 = Infinity;

		for (let rad = 0; rad <= maxR; rad++) {
			if (enIyi && rad * IZGARA_ADIM - kayma > Math.sqrt(enIyiD2)) break;
			const ix0 = Math.max(0, sx - rad);
			const ix1 = Math.min(gw - 1, sx + rad);
			const iy0 = Math.max(0, sy - rad);
			const iy1 = Math.min(gh - 1, sy + rad);

			for (let iy = iy0; iy <= iy1; iy++) {
				for (let ix = ix0; ix <= ix1; ix++) {
					if (Math.abs(iy - sy) < rad && ix > sx - rad && ix < sx + rad) {
						ix = sx + rad - 1;
						continue;
					}
					const idx = iy * gw + ix;
					if (!bos[idx]) continue;
					if (sadeceErisilebilir && !erisilebilir[idx]) continue;
					const px = hucreX(ix);
					const py = hucreY(iy);
					const d2 = (px - x) ** 2 + (py - y) ** 2;
					if (d2 < enIyiD2 && (!kosul || kosul(px, py))) {
						enIyiD2 = d2;
						enIyi = [ix, iy];
					}
				}
			}
		}
		return enIyi;
	}

	const [startIx, startIy] = posToGrid(plan.start.x, plan.start.y);
	const baslangicHucre = enYakinBosHucre(hucreX(startIx), hucreY(startIy));
	if (baslangicHucre) {
		const kuyruk = new Int32Array(gw * gh);
		let bas = 0;
		let son = 0;
		const bIdx = baslangicHucre[1] * gw + baslangicHucre[0];
		erisilebilir[bIdx] = 1;
		kuyruk[son++] = bIdx;
		const komsu = [-1, 1, -gw, gw];
		while (bas < son) {
			const cur = kuyruk[bas++];
			const cx = cur % gw;
			const cy = (cur - cx) / gw;
			for (let k = 0; k < 4; k++) {
				const nx = cx + (k === 0 ? -1 : k === 1 ? 1 : 0);
				const ny = cy + (k === 2 ? -1 : k === 3 ? 1 : 0);
				if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
				const nIdx = cur + komsu[k];
				if (bos[nIdx] && !erisilebilir[nIdx]) {
					erisilebilir[nIdx] = 1;
					kuyruk[son++] = nIdx;
				}
			}
		}
	}

	function erisilebilirHucre(x, y, alan = undefined) {
		if (carpiyorMu(x, y)) return null;
		return enYakinBosHucre(x, y, true, (hx, hy) => temizHat(x, y, hx, hy, alan), 1);
	}

	function yolAlani(oda, hedefOda, alandaKal) {
		return alandaKal || (oda && oda === hedefOda) ? oda : undefined;
	}

	// A* tamponlari (tekrar tahsis yok; Float64 ile hassasiyet kaybi onlenir)
	const gSkor = new Float64Array(gw * gh);
	const geldigi = new Int32Array(gw * gh);
	const damga = new Uint32Array(gw * gh);
	let aktifDamga = 1;

	/**
	 * Kesinlesmis hedefe 0.1 m izgarada A* + kose duzlestirme.
	 * @returns {Array<{x:number, y:number}>}
	 */
	function yolBul(x0, y0, x1, y1, alandaKal = false) {
		const oda = odaBul(x0, y0);
		const hedefOda = odaBul(x1, y1);
		if (alandaKal && oda !== hedefOda) return [];
		const alan = yolAlani(oda, hedefOda, alandaKal);
		const hedef = { x: x1, y: y1 };

		// Izgaraya baglanan kisa parcalar da acik olmali; son nokta degismez.
		const bas = erisilebilirHucre(x0, y0, alan);
		const bit = erisilebilirHucre(x1, y1, alan);
		if (!bas || !bit) return [];

		// Dogrudan engelsiz hat varsa A*'a gerek yok
		if (temizHat(x0, y0, x1, y1, alan)) {
			return [hedef];
		}

		aktifDamga += 1;
		if (aktifDamga >= 0xfffffffe) {
			damga.fill(0);
			aktifDamga = 1;
		}
		const d = aktifDamga;
		const startIdx = bas[1] * gw + bas[0];
		const goalIdx = bit[1] * gw + bit[0];
		const gx = bit[0];
		const gy = bit[1];

		const heap = new MinHeap();
		damga[startIdx] = d;
		gSkor[startIdx] = 0;
		geldigi[startIdx] = -1;
		heap.push({ idx: startIdx, g: 0, f: Math.hypot(gx - bas[0], gy - bas[1]) });

		const yonler = [
			[1, 0, 1],
			[-1, 0, 1],
			[0, 1, 1],
			[0, -1, 1],
			[1, 1, Math.SQRT2],
			[-1, 1, Math.SQRT2],
			[1, -1, Math.SQRT2],
			[-1, -1, Math.SQRT2],
		];
		const hucreUygun = (ix, iy) => bos[iy * gw + ix] &&
			(alan === undefined || odaBul(hucreX(ix), hucreY(iy)) === alan);

		let bulundu = false;
		let adimSay = 0;

		while (heap.size > 0 && adimSay < 120000) {
			const cur = heap.pop();
			const cIdx = cur.idx;
			if (cur.g > gSkor[cIdx] + 1e-6) continue;
			adimSay += 1;
			if (cIdx === goalIdx) {
				bulundu = true;
				break;
			}
			const cx = cIdx % gw;
			const cy = (cIdx - cx) / gw;
			const curG = gSkor[cIdx];

			for (let k = 0; k < 8; k++) {
				const dx = yonler[k][0];
				const dy = yonler[k][1];
				const nx = cx + dx;
				const ny = cy + dy;
				if (nx < 0 || nx >= gw || ny < 0 || ny >= gh) continue;
				const nIdx = ny * gw + nx;
				if (!hucreUygun(nx, ny)) continue;
				// Capraz geciste iki komsu da bos olmali (kose kesmesin)
				if (dx !== 0 && dy !== 0) {
					if (!hucreUygun(nx, cy) || !hucreUygun(cx, ny)) continue;
				}
				const ng = curG + yonler[k][2];
				if (damga[nIdx] !== d || ng + 1e-6 < gSkor[nIdx]) {
					damga[nIdx] = d;
					gSkor[nIdx] = ng;
					geldigi[nIdx] = cIdx;
					const hx = Math.abs(gx - nx);
					const hy = Math.abs(gy - ny);
					const h = Math.max(hx, hy) + (Math.SQRT2 - 1) * Math.min(hx, hy);
					heap.push({ idx: nIdx, g: ng, f: ng + h });
				}
			}
		}

		if (!bulundu) return [];

		// Ham yolu cikar
		const ham = [];
		let cur = goalIdx;
		while (cur !== -1) {
			const cx = cur % gw;
			const cy = (cur - cx) / gw;
			ham.push({ x: hucreX(cx), y: hucreY(cy) });
			cur = geldigi[cur];
		}
		ham.reverse();
		if (ham.at(-1).x !== x1 || ham.at(-1).y !== y1) ham.push(hedef);

		// Kose duzlestirme (gorus hatti ile gereksiz ara dugumleri at)
		const duz = [];
		let ax = x0;
		let ay = y0;
		let i = 0;
		while (i < ham.length) {
			let enUzak = i;
			// Ikili arama yerine geriye tarama: yol kisa ve temizHat hizli
			for (let j = ham.length - 1; j > i; j--) {
				if (temizHat(ax, ay, ham[j].x, ham[j].y, alan)) {
					enUzak = j;
					break;
				}
			}
			const nokta = ham[enUzak];
			duz.push(nokta);
			ax = nokta.x;
			ay = nokta.y;
			i = enUzak + 1;
		}
		return duz;
	}

	/**
	 * Noktanin bulundugu odayi dondurur (koridor/bekleme icin null).
	 */
	function odaBul(x, y) {
		for (const oda of plan.odalar) {
			if (x >= oda.x0 && x <= oda.x1 && y >= oda.y0 && y <= oda.y1) {
				return oda;
			}
		}
		return null;
	}

	function planNoktasiEngelli(x, y) {
		return !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > katW || y < 0 || y > katD ||
			planEngeller.some((r) => dikdortgende(x, y, r));
	}

	// GLB, nesneleri malzemeye gore birlestirir. Mobilya yuksekligi ve mimari
	// parcanin turu, gorunen yuzeyin plan uzerindeki yerinden bulunur.
	function yuzeyTuru(x, y, yukseklik, yukari, grup) {
		if (Math.abs(yukseklik) < 0.03 && yukari) return { tur: 'zemin' };
		if (grup === 'mobilya') {
			const yuksekEsya = plan.mobilya.find((m) => {
				if (m.h < 1.6 || yukseklik > m.h + 0.08 || !dikdortgende(x, y, m.rect, 0.08)) return false;
				const rad = (m.rot || 0) * Math.PI / 180;
				const dx = x - m.x;
				const dy = y - m.y;
				return Math.abs(dx * Math.cos(rad) + dy * Math.sin(rad)) <= m.w / 2 + 0.08 &&
					Math.abs(-dx * Math.sin(rad) + dy * Math.cos(rad)) <= m.d / 2 + 0.08;
			});
			return { tur: 'esya', yuksek: Boolean(yuksekEsya), bitki: yuksekEsya?.tip === 'roslina' };
		}
		if (dikdortgende(x, y, plan.otwor, 0.065)) return { tur: 'otwor' };
		if (grup === 'szklo') return { tur: 'cam' };
		if (dikdortgende(x, y, plan.winda.kapi, 0.08) ||
			plan.kapilar.some((k) => k.kanat && yukseklik <= k.h && dikdortgende(x, y, k.kanat, 0.065)) ||
			duvarEngeller.some((r) => dikdortgende(x, y, r, 0.025))) return { tur: 'duvar' };
		if (camEngeller.some((r) => dikdortgende(x, y, r, 0.035))) return { tur: 'cam' };
		return { tur: 'esya' };
	}

	// Yuzeye dik uzakliktan isin boyunca geri cekilme mesafesini bul.
	function duvarPayi(dx, dy, mesafe, normal) {
		if (!normal) return DUVAR_PAYI;
		const dik = Math.abs(dx * normal.x + dy * normal.y);
		return dik <= DUVAR_PAYI ? mesafe : mesafe * DUVAR_PAYI / dik;
	}

	function imlecHedefi(x0, y0, x1, y1) {
		const normal = { x: 0, y: 0 };
		const duvar = ilkKesisim(x0, y0, x1, y1, imlecDuvarlari, null, normal);
		const cam = ilkKesisim(x0, y0, x1, y1, camEngeller);
		const otwor = ilkKesisim(x0, y0, x1, y1, [plan.otwor]);
		const uzak = Math.hypot(x1 - x0, y1 - y0);
		const sert = duvar ?? 1;
		const yumusak = Math.min(cam ?? 1, otwor ?? 1);
		if (duvar === null && yumusak >= 0.999) return { x: x1, y: y1 };
		const mesafe = sert <= yumusak
			? uzak * sert - duvarPayi((x1 - x0) * sert, (y1 - y0) * sert, uzak * sert, normal)
			: uzak * yumusak - CAM_PAYI;
		if (mesafe <= 0 || (sert > yumusak && mesafe < 0.15)) return null;
		return { x: x0 + (x1 - x0) * mesafe / uzak, y: y0 + (y1 - y0) * mesafe / uzak };
	}

	function tiklamaYolu(x0, y0, x, y, { tur, yuksek, normal }) {
		const bosSonuc = { hedef: null, yol: [] };
		const ara = Math.hypot(x - x0, y - y0);
		if (ara < EPS || ara > TIKLAMA_MENZILI + EPS) return bosSonuc;
		const alandaKal = tur !== 'zemin';
		const oda = odaBul(x0, y0);
		const dx = (x - x0) / ara;
		const dy = (y - y0) / ara;
		const otworT = ilkKesisim(x0, y0, x, y, [plan.otwor]);
		if (!alandaKal && otworT === null) {
			const hedefOda = odaBul(x, y);
			const alan = yolAlani(oda, hedefOda, alandaKal);
			if (!erisilebilirHucre(x0, y0, alan)) return bosSonuc;
			let hedef = { x, y };
			if (!erisilebilirHucre(x, y, alan)) {
				const uygun = (hx, hy) => odaBul(hx, hy) === hedefOda &&
					ilkKesisim(hx, hy, x, y, duvarCamEngeller) === null &&
					ilkKesisim(x0, y0, hx, hy, duvarCamEngeller) === null;
				const hucre = enYakinBosHucre(x, y, true, uygun, Math.max(gw, gh));
				if (!hucre) return bosSonuc;
				hedef = { x: hucreX(hucre[0]), y: hucreY(hucre[1]) };
			}
			const yol = yolBul(x0, y0, hedef.x, hedef.y);
			return yol.length ? { hedef, yol } : bosSonuc;
		}

		if (!erisilebilirHucre(x0, y0, alandaKal ? oda : undefined)) return bosSonuc;
		const otwor = tur === 'otwor' || !alandaKal;
		const sert = tur === 'duvar' || (tur === 'esya' && yuksek);
		const alcak = tur === 'esya' && !yuksek;
		let mesafe = otwor && otworT !== null ? otworT * ara : ara;
		let yuzX = x;
		let yuzY = y;
		if (tur === 'duvar' && !normal) {
			const duvarNormali = { x: 0, y: 0 };
			const t = ilkKesisim(x0, y0, x, y, duvarEngeller, null, duvarNormali);
			if (t !== null) {
				mesafe = t * ara;
				yuzX = x0 + dx * mesafe;
				yuzY = y0 + dy * mesafe;
				normal = duvarNormali;
			}
		}
		const pay = sert ? duvarPayi(yuzX - x0, yuzY - y0, mesafe, normal) : alcak ? 0 : CAM_PAYI;
		if (mesafe <= pay || (!sert && !alcak && mesafe - pay < 0.15)) return bosSonuc;
		const tx = x0 + dx * (mesafe - pay);
		const ty = y0 + dy * (mesafe - pay);
		// Cam ve asansorun gorunen yuzu, plandaki kalinligin icinde olabilir.
		const onT = ilkKesisim(x0, y0, x, y, planEngeller, (r) => dikdortgende(x, y, r, 0.005));
		const on = Math.max(0, Math.min(mesafe, (onT ?? 1) * ara) - 0.015);
		const onX = x0 + dx * on;
		const onY = y0 + dy * on;
		const alan = yolAlani(oda, odaBul(tx, ty), alandaKal);
		const odadanBaslar = alandaKal || !oda || erisilebilirHucre(x0, y0, oda);
		const engeller = otwor ? planEngeller : duvarCamEngeller;
		const uygun = (hx, hy) => {
			const hedefOda = odaBul(hx, hy);
			const yeterliPay = !sert || (normal
				? Math.abs((hx - yuzX) * normal.x + (hy - yuzY) * normal.y) >= DUVAR_PAYI - EPS
				: Math.hypot(hx - x, hy - y) >= 0.95);
			return (!alandaKal || hedefOda === oda) && (odadanBaslar || hedefOda !== oda) &&
				yeterliPay &&
				(!alcak || (hx - x) * dx + (hy - y) * dy <= EPS) &&
				ilkKesisim(x0, y0, hx, hy, engeller) === null &&
				ilkKesisim(onX, onY, hx, hy, engeller) === null;
		};
		let hedef;
		if (!alcak && uygun(tx, ty) && erisilebilirHucre(tx, ty, alan)) {
			hedef = { x: tx, y: ty };
		} else {
			const hucre = enYakinBosHucre(tx, ty, true, uygun, Math.max(gw, gh));
			if (!hucre) return bosSonuc;
			hedef = { x: hucreX(hucre[0]), y: hucreY(hucre[1]) };
		}
		const yol = yolBul(x0, y0, hedef.x, hedef.y, alandaKal);
		return yol.length ? { hedef, yol } : bosSonuc;
	}

	function koridoraGiris(x, y, yaw) {
		if (planNoktasiEngelli(x, y) || odaBul(x, y)) return null;
		const hucre = enYakinBosHucre(x, y, true, (hx, hy) => !odaBul(hx, hy) &&
			duvarKesisimi(x, y, hx, hy) === null, Math.max(gw, gh));
		if (!hucre) return null;
		const hx = hucreX(hucre[0]);
		const hy = hucreY(hucre[1]);
		const menzil = Math.hypot(katW, katD);
		function aciklik(aci) {
			const t = ilkKesisim(hx, hy, hx - Math.sin(aci) * menzil, hy + Math.cos(aci) * menzil, duvarCamEngeller);
			return (t ?? 1) * menzil;
		}
		if (aciklik(yaw) < 2.5) {
			let enAcik = -1;
			for (let i = 0; i < 16; i++) {
				const aci = i * Math.PI / 8;
				const uzak = aciklik(aci);
				if (uzak > enAcik) {
					enAcik = uzak;
					yaw = aci;
				}
			}
		}
		return { x: hx, y: hy, yaw };
	}

	/**
	 * Tek giris noktasi hesabi: kapidan ~0.9 m iceride, yuruyerek erisilebilen
	 * en yakin bos hucre, bakis odanin en uzak derinligine.
	 * @param {object|string} odaVeyaId
	 */
	function giris(odaVeyaId) {
		const oda = typeof odaVeyaId === 'string'
			? plan.odalar.find((o) => o.id === odaVeyaId || o.link === odaVeyaId)
			: odaVeyaId;

		if (!oda) {
			const sx = plan.start.x;
			const sy = plan.start.y;
			const px = plan.start.patrzy[0];
			const py = plan.start.patrzy[1];
			return {
				x: sx,
				y: sy,
				bakX: px,
				bakY: py,
				yaw: yawHesapla(sx, sy, px, py),
				oda: null,
			};
		}

		// Odanin birincil kapisi
		const kapilar = plan.kapilar.filter((k) => k.oda === oda.id);
		const kapi = kapilar.find((k) => k.tur === 'przesuwne') || kapilar[0];

		let hedefX = 0.5 * (oda.x0 + oda.x1);
		let hedefY = 0.5 * (oda.y0 + oda.y1);

		if (kapi) {
			const [kx0, ky0, kx1, ky1] = kapi.rect;
			const kcx = 0.5 * (kx0 + kx1);
			const kcy = 0.5 * (ky0 + ky1);
			const rcx = 0.5 * (oda.x0 + oda.x1);
			const rcy = 0.5 * (oda.y0 + oda.y1);

			let nx = 0;
			let ny = 0;
			if (kapi.eksen === 'x') {
				nx = rcx >= kcx ? 1 : -1;
			} else {
				ny = rcy >= kcy ? 1 : -1;
			}
			hedefX = Math.max(oda.x0 + 0.3, Math.min(oda.x1 - 0.3, kcx + nx * 0.9));
			hedefY = Math.max(oda.y0 + 0.3, Math.min(oda.y1 - 0.3, kcy + ny * 0.9));
		}

		// Merdiven kovasinda y <= 23.85 sinirina uy
		const sinir = [oda.x0 + 0.1, oda.y0 + 0.1, oda.x1 - 0.1,
			oda.tur === 'schody' ? Math.min(oda.y1 - 0.1, 23.6) : oda.y1 - 0.1];
		const sinirda = (x, y) => dikdortgende(x, y, sinir);
		const [ix, iy] = posToGrid(hedefX, hedefY);
		const hx = hucreX(ix);
		const hy = hucreY(iy);

		const hucre =
			enYakinBosHucre(hx, hy, true, sinirda) ||
			enYakinBosHucre(hx, hy, false, sinirda) ||
			enYakinBosHucre(hx, hy, true);

		const ex = hucre ? hucreX(hucre[0]) : hedefX;
		const ey = hucre ? hucreY(hucre[1]) : hedefY;

		// Bakis yonu: odanin en uzak derinligine (ic koselerden en uzak olani + merkez harmani)
		const payX = Math.min(0.65, (oda.x1 - oda.x0) * 0.25);
		const payY = Math.min(0.65, (oda.y1 - oda.y0) * 0.25);
		const adaylar = [
			[oda.x0 + payX, oda.y0 + payY],
			[oda.x1 - payX, oda.y0 + payY],
			[oda.x0 + payX, oda.y1 - payY],
			[oda.x1 - payX, oda.y1 - payY],
			[0.5 * (oda.x0 + oda.x1), 0.5 * (oda.y0 + oda.y1)],
		];
		let enUzak = adaylar[4];
		let maxD2 = -1;
		for (const a of adaylar) {
			const d2 = (a[0] - ex) * (a[0] - ex) + (a[1] - ey) * (a[1] - ey);
			if (d2 > maxD2) {
				maxD2 = d2;
				enUzak = a;
			}
		}
		// Kose yerine biraz merkeze cekerek duvar kosesine saplanmayi onle
		const rcx = 0.5 * (oda.x0 + oda.x1);
		const rcy = 0.5 * (oda.y0 + oda.y1);
		const bakX = enUzak[0] * 0.72 + rcx * 0.28;
		const bakY = enUzak[1] * 0.72 + rcy * 0.28;

		return {
			x: ex,
			y: ey,
			bakX,
			bakY,
			yaw: yawHesapla(ex, ey, bakX, bakY),
			oda,
		};
	}

	/**
	 * Plan ekseninde (x0, y0) -> (x1, y1) bakisi icin Three.js kamera yaw acisi (radyan).
	 * Three.js'te varsayilan kamera (yaw=0) -Z yonune bakar (plan +y).
	 * Y ekseni etrafinda +yaw donusu bakis yonunu (-sin(yaw), 0, -cos(yaw)) yapar.
	 */
	function yawHesapla(x0, y0, x1, y1) {
		const dx = x1 - x0;
		const dz = -(y1 - y0);
		return Math.atan2(-dx, -dz);
	}

	return {
		carpiyorMu,
		yuruAdim,
		duvarKesisimi,
		yolBul,
		yuzeyTuru,
		imlecHedefi,
		tiklamaYolu,
		planNoktasiEngelli,
		koridoraGiris,
		odaBul,
		giris,
		yawHesapla,
		engeller: { aabb: aabbEngeller, obb: obbEngeller },
	};
}
