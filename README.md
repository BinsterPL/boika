# BOIKA badge (MGU Store)

Srebrny napis **BOIKA** z paskami w kolorach M na górze zegarów (BMW iDrive 7 / MGU),
z animacją powitania, wskaźnikiem rozgrzania silnika i kafelkiem w iDrive.
Rysowany przez [cluster-render](https://github.com/robertnisipeanu/idrive-apps).

![podgląd](assets/preview.png)

## Instalacja z MGU Store

1. W aucie otwórz **MGU Store → Settings → Add source**.
2. Wpisz `BinsterPL/boika` i wybierz gałąź **`mgu-store`**.
3. Zainstaluj **BOIKA badge (iDrive)**. Store sam doinstaluje usługę **BOIKA badge**,
   a jeśli ich nie ma, także `cluster-render` i `app-privacy`.

## Kafelek w iDrive

W aplikacjach auta pojawia się **Napis BOIKA**. Na stronie:

| Przycisk | Co robi |
|---|---|
| Zawsze widoczny | napis jest cały czas |
| Tylko po starcie (30 s) | napis wita przy starcie auta i po 30 s znika |
| Wyłączony | napisu nie ma |
| Pokaż animację | odtwarza powitanie teraz |
| Wskaźnik rozgrzania: wł./wył. | włącza lub wyłącza pasek rozgrzewania |

Aktywny tryb ma znaczek ✓, a wybór zostaje po restarcie auta. W linii stanu widać
temperaturę oleju.

Przy każdym pokazaniu cały napis łagodnie się rozjaśnia (1 s), bez ruchu, i tak samo łagodnie gaśnie.
Pasek rozgrzewania pojawia się i znika w ten sam sposób.

## Wskaźnik rozgrzania silnika

Po **zimnym** starcie pod napisem pojawia się pasek „OLEJ 34°C”, który wypełnia się
w kolorach M aż do 75°C. Wtedy na 6 s pokazuje „SILNIK GOTOWY ✓” i znika. Gdy silnik
jest już ciepły, pasek się nie pokazuje. Jeśli auto nie podaje temperatury oleju,
pasek używa temperatury płynu („PŁYN”).

Temperatura jest czytana z sygnałów auta (`de.bmw.infotainment.vehicle.CDS`,
`statusEngineTemperature`) tylko do odczytu, niczego w aucie nie zmienia. Nie każde
auto samo wysyła zmiany tego sygnału, więc usługa dopytuje o niego co 3 s (podczas
grzania i przy otwartym kafelku) albo co 15 s. Jeśli głowica go nie udostępni, napis
BOIKA działa dalej normalnie, tylko bez paska.

Po włączeniu wskaźnika na ciepłym silniku na chwilę pojawia się „SILNIK GOTOWY ✓”.

Gdy zegary akurat nie pokazują napisu (np. przy ostrzeżeniu albo otwartych drzwiach
same chowają takie warstwy), w kafelku widać „zegary: zajęte”.

**Uwaga:** dopóki napis jest na ekranie, zegary chowają fabryczny widżet multimediów
(tak działa warstwa `panel` w cluster-render). W trybie „Tylko po starcie” widżet wraca,
gdy napis zniknie.

## Lepsza mapa CarPlay na zegarach (Brusk-eng)

[Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster) ma nowszą
wersję mapy CarPlay na zegarach (`carplay-map` 0.2.20: 7 kl./s, dopasowane kadrowanie,
pomija widżety pogody). Ma tę samą nazwę co wersja 0.2.0 od isaakbruno2, więc wchodzi jako aktualizacja.

1. **MGU Store → Installed:** jeśli jest **Waze on cluster** albo **Maps on cluster** (od robertn),
   odinstaluj je. Wersja Brusk-eng odmawia instalacji obok nich, bo walczą o to samo miejsce na zegarach.
2. **Settings → Add source** → `Brusk-eng/carplay-map-cluster`, gałąź `main`.
3. Zainstaluj **CarPlay map → cluster** i **Map on cluster** (przełącznik w iDrive).
4. Zrestartuj auto (zgaś i odpal).

Jeśli Store nie pozwoli zainstalować nowej mapy na starą, najpierw odinstaluj starą
**CarPlay map → cluster** w **Installed**, potem wróć do punktu 3.

Mapa i napis BOIKA nie przeszkadzają sobie: mapa jest w oknie mapy, napis nad nim.

## Zmiana pozycji

Zrób zdjęcie zegarów z napisem. Pozycję poprawia się w tym repo
(`native/boika-badge/boika-badge.js`, plus nowy numer `version` w `component.json`
i `mgu-repo.json`), a w aucie wystarczy zaktualizować w MGU Store.

Domyślnie: 326×68 px na `x=799`, `y=44` (panel zegarów ma 1920×720, tyle co ekran):
widoczny środek napisu na środku ekranu, litery na wysokości liczb „260” i „100”.

### Dla chętnych, przez SSH

Siatka co 100 px do dokładnego dopasowania:

```sh
systemctl stop boika-badge
node /var/opt/boika-badge/current/boika-badge.js --grid
```

Ustawienia bez nowej wersji: `/var/opt/boika-badge.json`, np.
`{"x": 799, "y": 50, "mode": "start", "startSeconds": 20, "warmup": true, "warmThreshold": 80}`,
potem `systemctl restart boika-badge`.
Logi: `journalctl -u boika-badge -n 30`.

## Licencje

- `native/boika-badge/` (usługa): MIT. Odczyt temperatury (`engine.js`) wzorowany na
  `oapgen` i `car_vitals` z [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT).
  Znaki paska (`font.js`) z czcionki DejaVu Sans (licencja Bitstream Vera).
- `app/boika_badge_app/` (kafelek w iDrive): GPL-3.0-or-later (`LICENSE-GPL-3.0.txt`).
  Cykl życia apki pochodzi z `carplay_map_toggle` z
  [Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster), GPL-3.0-or-later.
