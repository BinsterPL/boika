# BOIKA badge (MGU Store)

Srebrny napis **BOIKA** z paskami w kolorach M na górze zegarów (BMW iDrive 7 / MGU).
Rysowany przez [cluster-render](https://github.com/robertnisipeanu/idrive-apps) jako warstwa z przezroczystym tłem.

![podgląd](assets/preview.png)

## Instalacja z MGU Store

1. W aucie otwórz **MGU Store → Settings → Add source**.
2. Wpisz to repo (`BinsterPL/...`) i wybierz gałąź, na której leży ten plik.
3. Zainstaluj **BOIKA badge**. Store sam doinstaluje `cluster-render`, jeśli go nie ma.

Uwaga: dopóki napis jest na ekranie, zegary chowają fabryczny widżet multimediów
(tak działa warstwa `panel` w cluster-render).

## Zmiana pozycji bez SSH

Zrób zdjęcie zegarów z napisem. Pozycję poprawia się w tym repo
(`x`, `y`, `w`, `h` w `native/boika-badge/boika-badge.js`, plus nowy numer
`version` w `component.json` i `mgu-repo.json`), a w aucie wystarczy
zaktualizować **BOIKA badge** w MGU Store.

## Pozycja i rozmiar (dla chętnych, przez SSH)

Panel zegarów ma 1920×720 px, czyli tyle, co ekran. Domyślnie napis ma 326×68
na `x=799`, `y=44`: widoczny środek napisu dokładnie na środku ekranu, litery na wysokości liczb „260” i „100”.

**Dokładne dopasowanie:** przez SSH na głowicy:

```sh
systemctl stop boika-badge
node /var/opt/boika-badge/current/boika-badge.js --grid
```

Na zegarach pojawia się siatka co 100 px z numerami i napis na wierzchu. Zrób zdjęcie,
odczytaj współrzędne, Ctrl+C, `systemctl start boika-badge`.

Zmiana bez nowej wersji: plik `/var/opt/boika-badge.json` na głowicy, np.:

```json
{"x": 799, "y": 50, "w": 326, "h": 68, "opacity": 1}
```

potem `systemctl restart boika-badge`. Plik zostaje przy aktualizacjach.

## Wyłączanie i logi

```sh
systemctl stop boika-badge
systemctl start boika-badge
journalctl -u boika-badge -n 30
```

Usuwanie: w MGU Store, w zakładce **Installed**.

## Zmiana napisu

`native/boika-badge/image.js` to obraz 420×90 RGBA (zlib + base64). Źródłowy PNG jest w `assets/boika.png`.
Po zmianie podbij `version` w `component.json` i `mgu-repo.json`.
