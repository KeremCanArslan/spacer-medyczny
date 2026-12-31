# Piętro w 3D: rzut z góry i spacer w przeglądarce

Przykładowe centrum medyczne na jednej kondygnacji 28 × 40 m. Układ jest przykładowy i nie przedstawia istniejącego budynku.

**Demo:** https://keremcanarslan.github.io/spacer-medyczny/

**English version:** https://keremcanarslan.github.io/spacer-medyczny/en/

- rzut 3D z nazwami i metrażem pomieszczeń
- spacer z poziomu oczu, na komputerze i na telefonie
- lista lokali ze statusem: wolny, rezerwacja, wynajęty
- osobny link do każdego pomieszczenia, na przykład `#gabinet-07`

Strona składa się z samych plików statycznych: wystarczy zwykły hosting, bez serwera aplikacji i bez abonamentu.

## Uruchomienie lokalne

```
python3 -m http.server 8000
```

Potem otwórz http://localhost:8000 w przeglądarce.

---

## In English

A sample medical centre floor, 28 × 40 m, shown as a 3D plan from above and as a walkthrough at eye level. The layout is an example, not an existing building. Static files only, built with three.js; the model and the light were prepared in Blender.

## Źródła / Credits

| Element | Źródło | Licencja |
|---|---|---|
| three.js, OrbitControls, GLTFLoader, DRACOLoader | threejs.org | MIT (`vendor/three-LICENSE.txt`) |
| Draco decoder | google/draco | Apache 2.0 (`licencje/Apache-2.0.txt`) |
| Hanken Grotesk | Google Fonts | SIL OFL 1.1 (`varlik/font/OFL.txt`) |
| Tekstury: laminate_floor_02, oak_veneer_01, rough_linen, wide_street_01 | polyhaven.com | CC0 |
| Tekstura: Terrazzo012 | ambientcg.com | CC0 |
