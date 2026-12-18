# BOIKA badge (MGU Store)

Srebrny napis **BOIKA** z paskami w kolorach M na górze zegarów (BMW iDrive 7 / MGU),
z animacją powitania, wskaźnikiem rozgrzania silnika, wskaźnikiem wypalania DPF, średnim spalaniem i kafelkiem w iDrive.
Rysowany przez [cluster-render](https://github.com/robertnisipeanu/idrive-apps).

![podgląd](assets/preview.png)

## Wersja lekka (domyślna od 2.7.0)

Domyślnie BOIKA robi tylko to: **napis** (z paskiem rozgrzewania oleju), **wskaźnik DPF**,
**spalanie chwilowe**, **średnie spalanie** i **koszt trasy**, bez eko, akumulatora, baku i opon, żeby
jak najmniej obciążać jednostkę (muzyka CarPlay się zacinała).

Koszt trasy: trasa kończy się w chwili zgaszenia silnika i od razu pod napisem przez 10 s widać,
ile wyniosła (np. „14 KM · 7,80 ZŁ”). Przy ponownym włączeniu zapłonu albo odpaleniu silnika
pokazuje się znowu koszt poprzedniej trasy. W kafelku: ostatnia trasa i sumy dnia, 7 i 30 dni. Spalanie chwilowe jest czytane tylko
wtedy, gdy okno spalania jest na zegarach; przycisk „Spalanie chwilowe” w kafelku wybiera:
**obrazek** (domyślnie, wysyłany najwyżej co 2 s i tylko przy zmianie, jak w 1.9.0), **tekst**
(rysowany przez zegary, płynniej) albo **wył.**. Średnia jest czytana raz na minutę. Pełną wersję przywraca `"full": true` w `/var/opt/boika-badge.json`.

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
| Wskaźnik DPF: wł./wył. | włącza lub wyłącza wskaźnik wypalania filtra |
| Średnie spalanie: trasa 1 / trasa 2 / wył. | które średnie spalanie pokazać na zegarach |
| Odczyty z auta: wł./wył. | wył. = tylko napis i pasek oleju, bez okna spalania, DPF, akumulatora, opon i tras (do sprawdzenia, czy odczyty nie zacinają muzyki); usługa restartuje się przy zmianie |
| Odświeżanie spalania: co 2 s / 1 s / 0,5 s | jak często czytać spalanie chwilowe, gdy okno jest widoczne (domyślnie 2 s; częściej = żywiej, ale więcej pracy dla jednostki) |
| Cena ropy: … (+1 gr) / −1 gr | cena paliwa do liczenia kosztów tras |

Aktywny tryb ma znaczek ✓, a wybór zostaje po restarcie auta. W liniach stanu widać
temperaturę oleju oraz sadzę w filtrze i kilometry od ostatniego wypalania.

Przy każdym pokazaniu cały napis łagodnie się rozjaśnia (1 s), bez ruchu, i tak samo łagodnie gaśnie.
Pasek rozgrzewania pojawia się i znika w ten sam sposób.

## Wskaźnik rozgrzania silnika

Po **zimnym** starcie pod napisem pojawia się pasek „OLEJ 34°C”, który wypełnia się
w kolorach M aż do 75°C. Wtedy na 6 s pokazuje „SILNIK GOTOWY ✓” i znika. Gdy silnik
jest już ciepły, pasek się nie pokazuje. Po postoju (np. godzina, dwie) pasek wraca przy następnej jeździe,
jeśli olej zdążył ostygnąć, a napis w trybie „Tylko po starcie” znowu wita. Jeśli auto nie podaje temperatury oleju,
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

## Spalanie: teraz i średnio

Dopóki napis albo pasek jest na zegarach, auto chowa swoje okno ze spalaniem. Dlatego
BOIKA rysuje przy zerze obrotomierza, bez ramki, jak fabryczne napisy:

- duże **spalanie chwilowe** z podpisem „l/100 km”, odświeżane co 2 sekundy
  i wygładzone. Na postoju (poniżej 5 km/h) w l/h.
  Liczone z zużycia paliwa podawanego przez sterownik silnika (ten sam kanał diagnostyczny
  tylko do odczytu co DPF) i prędkości auta,
- paski M,
- **∅ średnie spalanie** (duża liczba pod paskami) z komputera pokładowego (`KombiIF.statusBordcomputerAverage`);
  gdy auto go nie poda, średnia z bieżącej (od 1 km) albo ostatniej trasy policzona przez BOIKA,
  odczytywane co 10 s, trasa 1 albo 2 do wyboru w kafelku.

Duża liczba jest biała. Kolorowanie (zielony poniżej średniej, czerwony przy mocnym gazie) można
włączyć w `/var/opt/boika-badge.json`: `"consColour": true`.

Z cluster-render 0.8.11 lub nowszym duża liczba jest **tekstem rysowanym przez zegary**: czcionka
idzie raz, a każda zmiana to tylko krótka wiadomość z liczbą (ok. 100 bajtów zamiast obrazka), więc
liczba zmienia się przy każdym nowym odczycie bez obciążania jednostki. Ze starszym
cluster-render liczba jest obrazkiem wysyłanym najwyżej co 2 s (przy częstszym wysyłaniu obrazów
zacinała się muzyka i mapa CarPlay). Średnia to osobna warstwa, wysyłana tylko przy zmianie.
W tle, do kosztów tras, zużycie paliwa jest czytane co 15 s.

Gdy napis znika, okno też znika i wraca fabryczne. Odczyt działa szybko tylko wtedy,
gdy okno jest widoczne. Pozycję można zmienić w `/var/opt/boika-badge.json`
(`consX`, `consY`, domyślnie 1490 i 262).

## Koszt tras i akumulator

BOIKA sumuje każdą jazdę: paliwo z chwilowego zużycia sterownika silnika i dystans z prędkości,
po cenie ropy ustawionej w kafelku (domyślnie 7,07 zł/l). Trasa kończy się, gdy silnik stoi
dłużej niż 3 minuty (postój start-stop na światłach jej nie przerywa) albo gdy głowica zasnęła.

- Przy następnym starcie pod napisem przez 6 s: koszt ostatniej trasy, np. „14 KM · 7,80 ZŁ”.
- Chwilę po starcie: napięcie akumulatora, np. „AKU 14,2 V” (na pomarańczowo poniżej 12,0 V
  albo powyżej 15,3 V). Napięcie jest też w linii stanu kafelka.
- Zaraz potem: **wynik eko** poprzedniej trasy, np. „EKO 72%” z zielonym paskiem, czyli jaką część
  jazdy (od 5 km/h) spalanie było zielone, wyraźnie poniżej średniej.
- W kafelku: ta trasa albo ostatnia (km, litry, zł, l/100, eko), sumy: dziś, 7 dni, 30 dni,
  eko z tygodnia i rekord (trasy od 3 min jazdy).
- **Bak**: litry w baku z auta (`KombiIF.statusRangeTankStatus`) i ile zmieści się do pełna,
  w złotówkach, np. „Bak: ~11 l · do pełna ~31 l ≈ 219 zł”. Pojemność baku: 42 l na start,
  potem tyle, ile auto pokazało najwięcej (po tankowaniu do pełna).

Dane tras są w `/var/opt/boika-trips.json` (ostatnie 62 dni). Napięcie jest czytane ze sterownika
silnika (UDS F442 / OBD 42), tylko do odczytu, raz po starcie i potem co 30 min.

## Ciśnienie w oponach

Po starcie, gdy czujniki w kołach się obudzą (w czasie jazdy), pod napisem przez 6 s widać auto
z góry i ciśnienie przy każdym kole w barach. Opona o 0,2 bara lub więcej poniżej ciśnienia
zadanego w aucie świeci na pomarańczowo z „!”, a panel zostaje 15 s. Gdy opona zacznie tracić
powietrze w czasie jazdy, panel pojawia się od razu. W kafelku: „Opony: 2,3 · 2,3 · 2,4 · 2,4 bar”.
Odczyt z `de.bmw.infotainment.vehicle.TPMS` (tylko do odczytu: po starcie, aż czujniki odpowiedzą, potem co 15 min).

## Wskaźnik wypalania DPF (diesle B47 / B57, np. 218d)

Gdy filtr cząstek stałych się wypala, pod napisem pojawia się „WYPALANIE” z paskiem,
który rośnie w miarę spalania sadzy. Na koniec przez 8 s widać „DPF WYPALONY ✓”.
Jeśli wypalanie zostało przerwane (np. zgaszony silnik albo koniec trasy), pojawia się
„WYPALANIE PRZERWANE” na pomarańczowo. Wtedy warto przy najbliższej okazji pojechać
dłuższą trasę. W kafelku widać ilość sadzy, kilometry od ostatniego wypalania
i postęp w procentach.

Dane pochodzą ze sterownika silnika (DDE) przez diagnostykę głowicy, **tylko do odczytu**.
Moduł `readonly-diag.js` przepuszcza wyłącznie odczyty (UDS 0x22) i blokuje wszystko
inne (zapisy, resety, kasowanie błędów), zanim opuści to głowicę. Sterownik nie podaje
wprost, że trwa wypalanie, więc wskaźnik zgaduje to po temperaturze przed filtrem
(ponad 500°C przez minutę). Zakończenie potwierdza licznik wypaleń. Szybka jazda bez
wypalania nie zostawia komunikatu.

W kafelku jest też historia trzech ostatnich wypaleń: data, po ilu km od poprzedniego i czy się udało.

Gdy auto nie ma B47 / B57 albo jego sterownik nie jest na liście, kafelek pokazuje
„nieobsługiwany sterownik silnika (kod)”. Ten kod przyda się, żeby go dopisać.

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

- `native/boika-badge/` (usługa): MIT. Odczyt temperatury (`engine.js`, `someipq.js`) wzorowany na
  `oapgen`, `signals.js` i `car_vitals` z [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT).
  `diag.js`, `readonly-diag.js` i `dids.js` pochodzą bez zmian z tego repo, a identyfikatory DPF
  z jego aplikacji `service` (MIT, `LICENSE-idrive7-apps.txt`). Sygnały spalania (`trip.js`, `fuel.js`) według `live_data` i `redline` z tego repo.
  Okno spalania (`consgfx.js`) rysowane czcionką Inter (SIL OFL 1.1, `LICENSE-Inter-OFL.txt`).
  Znaki paska (`font.js`) z czcionki DejaVu Sans (licencja Bitstream Vera).
- `app/boika_badge_app/` (kafelek w iDrive): GPL-3.0-or-later (`LICENSE-GPL-3.0.txt`).
  Cykl życia apki pochodzi z `carplay_map_toggle` z
  [Brusk-eng/carplay-map-cluster](https://github.com/Brusk-eng/carplay-map-cluster), GPL-3.0-or-later.
