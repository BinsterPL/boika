# Bimmer Voice PL 0.3.2

Eksperymentalny dodatek do MGU Store dla iDrive 7 SP18 (Linux x86_64). Kod powstał z myślą o F44. Wersja 0.3.2 wymaga jeszcze weryfikacji w samochodzie. Rozpoznaje lokalne komendy i odczytuje wyniki po polsku. Nie prowadzi swobodnej rozmowy z ChatGPT.

## Nasłuch w 0.3.2

Na postoju naciśnij krótko MIC. Aplikacja otwiera mikrofon przed sygnałem i uruchamia nagrywanie dopiero po nim. Mów po drugim tonie. Model ładuje się podczas nagrywania i jest zwalniany po każdej próbie. Po wykryciu mowy nagrywanie może zakończyć się po 0,85 s ciszy, najwcześniej po 1,5 s. Limit nagrania wynosi 6 s. Aplikacja ponawia wyświetlenie karty podczas nasłuchu i rozpoznawania.

M28 oznacza przekroczenie 14 s oczekiwania na wynik po nagraniu. Przy M25, M26, M27 lub M28 aplikacja nie wysyła ustawień do auta. Jeśli pojawi się „Ty”, sprawdź rozpoznany tekst na karcie. Przy „zimno mi” oczekiwana zmiana po stronie kierowcy wynosi +1 °C.

## Przyciszanie muzyki w 0.3.1

Przed sygnałem MIC usługa próbuje obniżyć główną głośność do około 32% poprzedniej wartości, co najmniej do poziomu 6. Wymaga jednego rozpoznanego odtwarzacza w trakcie odtwarzania i potwierdzonego braku wyciszenia przy głośności 11–60. Jeśli iDrive nie udostępnia tych danych, nasłuch działa bez przyciszenia. Jeśli sygnał i muzyka korzystają z tej samej regulacji, sygnał też może być cichszy.

Po odpowiedzi usługa sprawdza źródło i poziom ponownie. Przykładowo 35 spada do 11 i wraca do 35, a po „ciszej” do 32. Po ręcznej zmianie poziomu, pauzie, zmianie źródła, rozpoczęciu rozmowy, włączeniu wstecznego lub utracie odczytu muzyka może pozostać cicha. Wtedy ustaw głośność pokrętłem.

## Nowości w 0.3.0

Aktualizacja działa lokalnie i nie wymaga płatnych usług. Na postoju naciśnij krótko MIC i poczekaj na sygnał. Możesz połączyć jedną zmianę temperatury z jedną zmianą głośności. Asystent najpierw sprawdza obie nastawy, następnie wykonuje zmiany kolejno. Jeżeli jedna jest już ustawiona albo wykracza poza limit, nie zacznie zapisu. Brak potwierdzenia po pierwszym zapisie przerywa operację. Sprawdź wtedy panel. Jeśli potwierdzono tylko pierwszą zmianę, „cofnij” dotyczy tylko jej. Po dwóch potwierdzeniach cofa obie w odwrotnej kolejności, o ile odczyty nadal się zgadzają.

| Przykładowe polecenia | Efekt |
|---|---|
| Zimno mi i ścisz radio | Kierowca +1 °C i głośność −3 |
| Ciszej i ustaw dwadzieścia jeden i pół | Głośność −3 i kierowca 21,5 °C |
| Zapisz profil miasto / trasa / noc | Zapisuje obie aktualne nastawy pod wybraną nazwą |
| Pokaż profil trasa | Czyta zapisane temperatury bez ich ustawiania |
| Włącz profil trasa | Przywraca obie temperatury, nie zmienia trybu jazdy |
| Powtórz odpowiedź | Przywołuje ostatnią odpowiedź do 2 min, bez zmiany nastaw |
| Mów wolniej / mów normalnie / mów szybciej | Ustawia tempo syntezy polskiej mowy |
| Wycisz asystenta / włącz głos asystenta | Wyłącza lub przywraca odpowiedzi mówione, pozostawia sygnały |

Profile i preferencje są wspólne dla użytkowników auta. Plik /var/opt/bimmer-voice-pl/state/preferences.json zawiera tylko temperatury, tempo i włączenie głosu. Po restarcie nie ma automatycznego ustawiania klimatyzacji. Ponowny zapis profilu zastępuje jego poprzednią wartość. Do porównania mikrofonów służą zmiany energii w paśmie mowy. To nie jest pełna eliminacja echa ani odszumianie muzyki.

## Odpowiedzi po polsku

Po aktualizacji zapewnij internet na pobranie dodatkowych 10,1 MB z [PyPI](https://pypi.org/project/espeakng-loader/0.2.4/). Plik koła espeakng-loader dla Linux x86_64 jest sprawdzany przez SHA-256. Po instalacji [eSpeak NG](https://github.com/espeak-ng/espeak-ng) generuje mowę lokalnie. Brzmienie jest syntetyczne. Dostawca pakietu nie otrzymuje tekstu odpowiedzi ani nagrań.

Otwórz w Lab „Głos i temperatura”. Gdy pojawi się „PL: gotowy”, naciśnij MIC i po drugim tonie powiedz „Pokaż temperatury”. Odpowiedzi o wykonaniu zmiany wymagają potwierdzającego odczytu. Jeśli instalacja głosu się nie uda, komendy i sygnały działają dalej, a pobranie jest ponawiane po trzech minutach. Komunikat „brak głosu” lub „błąd głosu” wskazuje problem z syntezą. Nie podnoś głośności radia na potrzeby instalacji.

Dla profilu z dwoma mikrofonami wybierany jest kanał o wyraźnie lepszym stosunku sygnału do tła. Przy jednym mikrofonie kanał odniesienia głośników jest pomijany. Przy niepewnym wyniku drugi odczyt musi wskazywać to samo polecenie wraz z wartościami i strefą.

## Instalacja i wyłączenie

Jeśli wersja 0.2.0 zgłasza brak mgu-uplink 1.1.1, odśwież źródło i wybierz 0.2.1 lub nowszą. Ta poprawka korzysta z mechanizmu [Internet uplink 0.6.0](https://github.com/robertnisipeanu/mgu-store/blob/eedae89b43c5a572eb04360b016894d7fc86d2b7/native/mgu-uplink/README.md).

1. Na postoju odśwież źródło BinsterPL/boika na gałęzi mgu-store. Zainstaluj osobno narzędzie **Bimmer Voice PL**. Pakiet wymaga mgu-deploy 0.7.11, mgu-python 1.0.2 oraz mgu-uplink 0.6.0 lub zgodnych nowszych wersji. Nie uruchamiaj równolegle innego zamiennika asystenta.
2. Zapewnij internet przez MGU Uplink na czas pobrania silnika Vosk i polskiego modelu (około 60 MB). Pliki pobiera osobny proces bez uprawnień roota przez HTTPS z files.pythonhosted.org i alphacephei.com. Przed rozpakowaniem sprawdzane są sumy SHA-256. Po błędzie usługa ponawia przygotowanie po dwóch minutach. Rozpoznawanie działa lokalnie.
3. Opcjonalnie zaktualizuj BimmerGPT Lab do 0.2.6 i otwórz **Głos i temperatura**. Brak widocznego stanu może oznaczać także ograniczenia dostępu aplikacji do /run. Ekran Lab nie jest wymagany do działania usługi.
4. Po komunikacie gotowości naciśnij i puść przycisk mikrofonu w ciągu 0,7 s. Dopiero po sygnale powiedz jedno krótkie polecenie. Każda kolejna wypowiedź wymaga nowego naciśnięcia. Przy wyłączonej lub niedostępnej syntezie dwa jednakowe tony po wypowiedzi oznaczają obsłużenie polecenia. Po zmianie ustawień wymagany jest zgodny odczyt z BMW. Niski dźwięk oznacza błąd lub brak potwierdzenia. Przed powtórzeniem sprawdź panel, bo samochód mógł wykonać polecenie mimo braku odpowiedzi.
5. Aby wyłączyć usługę, odinstaluj **Bimmer Voice PL** w MGU Store. Samo zamknięcie lub usunięcie Lab pozostawia usługę aktywną. Usunięcie dodatku nie cofa ustawień klimatyzacji i głośności.

## Okno asystenta i sygnał startu

Wersja 0.2.4 korzysta z narzędzia Renderer (mgu-render) lub zgodnego renderd. Bez niego sterowanie działa jak wcześniej, ale okno nie pojawi się. W Lab może wtedy być widoczny komunikat „Brak okna”. Przy krótkim kliknięciu dodatek próbuje zamknąć okno dialogu mowy BMW, jeśli oprogramowanie udostępnia odpowiednią metodę bez parametrów. Fabryczny komunikat może nadal się pojawić.

Dwutonowy sygnał startowy jest mocniejszy. Mów po drugim tonie. Karta pokazuje stan nasłuchu, rozpoznaną wypowiedź i wynik przez około 6 sekund po odpowiedzi. Wynik zmiany zawiera wartości potwierdzone odczytem. Tekst wypowiedzi mogą zobaczyć pasażerowie. Nie trafia do pliku statusu. Karta nie przejmuje dotyku.

## Naciśnięcie MIC

Na postoju naciśnij przycisk na około 0,3 s i puść. Mów dopiero po sygnale dodatku. Fabryczny komunikat BMW może nadal być widoczny. Aplikacja podejmuje dwie ograniczone czasowo próby przerwania fabrycznej sesji po krótkim kliknięciu. Sam dialog BMW nie uruchamia mikrofonu.

- M10 oznacza wykrycie dialogu BMW bez potwierdzonego kliknięcia. M11 oznacza wciśnięcie, M12 nieprawidłowy czas, M13 nieznany sygnał, M16 brak puszczenia.
- M14 i M15 oznaczają blokadę podczas wykrytej rozmowy lub cofania.
- M21 oznacza brak toru mikrofonu, M22 brak sygnału startu, M23 brak nagrania, M24 błąd rozpoznawania.
- Jeżeli po naciśnięciu cały czas widać „Gotowy”, dodatek mógł nie otrzymać zdarzenia. Wróć do ekranu Głos i temperatura po zamknięciu fabrycznego okna.

## Rozpoznawanie

Po krótkiej pauzie można dokończyć zdanie. M25 oznacza brak słów, M26 niepewny wynik, M27 brak pasującej komendy lub potrzebnego kontekstu. Jeśli lokalny model obsługuje gramatykę, niepewny tekst przechodzi dodatkowe rozpoznanie ze słownikiem poleceń. Drugi odczyt musi potwierdzić to samo znaczenie. Przykładowe komendy to „daj głośniej”, „ścisz mi muzykę”, „ustaw mi temperaturę na dwadzieścia trzy stopnie” i „ile mamy stopni”. Ostatnie pytanie dotyczy nastaw klimatyzacji.

## Stan po uruchomieniu

Od wersji 0.2.2 asystent czeka na dostępność usług bez ponownego uruchamiania procesu. Brak Climate2 pozwala na działanie samego audio. Sygnał startu jest wymagany przed nagrywaniem. Status „Gotowy” oznacza dostępność interfejsów, a nie potwierdzenie działania mikrofonu lub zapisu.

- V01, V02, V03 oznaczają odpowiednio problem z modułem SOME/IP, katalogiem lub generatorem konfiguracji.
- V10 dotyczy przycisku na kierownicy, V11 obsługi audio, V12 sygnału dźwiękowego.
- „Czekam na iDrive” oznacza automatyczne ponawianie sprawdzania dostępności. Inne błędy startu pozostają widoczne do restartu usługi. V99 oznacza nieoczekiwany błąd startu.

## Komendy

Bez określenia strony polecenie zmiany temperatury dotyczy kierowcy. Można dopowiedzieć „u pasażera”, „po stronie kierowcy”, „w obu strefach” albo rozpocząć od strefy. Przykładowo „u pasażera cieplej o dwa stopnie”. Pytania o ustawienia wyświetlają wynik na ekranie Głos i temperatura w Lab. Nie ma odpowiedzi mówionej.

| Powiedz | Efekt |
|---|---|
| Zimno mi / gorąco mi | Kierowca +1 / −1 °C |
| Zrób cieplej u pasażera | Pasażer +1 °C |
| Ustaw dwadzieścia jeden i pół w obu strefach | Obie strefy 21,5 °C |
| Ciszej / głośniej | Zmiana o 3 jednostki, podgłaśnianie najwyżej do 60 |
| Jeszcze trochę | Powtórzenie względnej zmiany w ciągu 30 s |
| Cofnij | Ostatnia potwierdzona zmiana do 2 min, jeśli odczyt nadal się zgadza |
| Anuluj / zostaw jak jest / jednak nie | Brak nowej zmiany |
| Pół stopnia cieplej / chłodniej o półtora stopnia | +0,5 / −1,5 °C |
| Podnieś temperaturę o trzy stopnie / minus dwa | +3 / −2 °C |
| Marznę / ogrzej kabinę / podkręć ogrzewanie | +1 °C |
| Za duszno / schłodź wnętrze / jest mi za ciepło | −1 °C |
| Kierowca dwadzieścia jeden pasażer dwadzieścia trzy | Kierowca 21 °C, pasażer 23 °C |
| Wyrównaj temperatury / ustaw jak u kierowcy | Kopiuje nastawę kierowcy do pasażera jeden raz |
| Ustaw jak u pasażera | Kopiuje nastawę pasażera do kierowcy jeden raz |
| Zamień temperatury miejscami | Zamienia nastawy kierowcy i pasażera |
| Tryb chłodny / tryb komfort / tryb ciepły | Skróty do 20 / 22 / 24 °C bez zmiany trybu jazdy |
| Zapamiętaj temperatury | Zapisuje obie nastawy także po restarcie |
| Przywróć moje temperatury | Ustawia obie zapisane wartości |
| Pokaż temperatury / jaka jest temperatura | Obie nastawy na ekranie, bez pomiaru temperatury powietrza |
| Delikatnie ciszej / dużo głośniej | −1 / +5 jednostek |
| Ścisz radio o pięć / podgłośnij muzykę o dwa | −5 / +2 jednostki głównej głośności |
| Jaka jest głośność / sprawdź głośność | Poziom na ekranie, gdy dźwięk nie jest wyciszony |
| Jeszcze jeden stopień | Kontynuuje zmianę względną temperatury o 1 °C w tym samym kierunku |
| Pomoc / co potrafisz | Podpowiedź na ekranie |

Przy zmianach względnych można podać pół, jeden, półtora, dwa albo trzy stopnie. Głośność można zmieniać o 1–5 jednostek. Dla „jeszcze raz” i „cofnij” bieżące ustawienie musi odpowiadać ostatniemu potwierdzeniu. Odczyty, pomoc i zapis ulubionych nie zastępują ostatniej zmiany.

Zakres wyboru temperatury wynosi 18–28 °C. Cofnięcie odtwarza poprzedni odczyt. Ponowne krótkie naciśnięcie w trakcie rozpoznawania przerywa operację, ale nie odwróci już wysłanej zmiany. Program pomija komendy przy wykrytej rozmowie lub biegu wstecznym. To zależy od dostępności sygnałów. Brak zgodnego formatu Climate2 blokuje zapis temperatury.

## Ograniczenia

Usługa systemowa działa jako root od uruchomienia MGU. Korzysta z wewnętrznych interfejsów BMW, może kolidować z fabrycznym asystentem lub CarPlay i obciążać pamięć podczas ładowania modelu. Po krótkim kliknięciu próbuje przerwać fabryczną sesję głosową. Nie zmienia kodowania przycisku. Długie przytrzymanie nie uruchamia dodatku. Używaj na postoju. Przy braku sygnału nie zakładaj, że nagrywanie się rozpoczęło.

Mikrofon SmartX otwiera się na jedną wypowiedź do 6 s. Plik WAV w /run ma ograniczone prawa i jest usuwany po przetworzeniu oraz przy starcie. Status zawiera czas i komunikat, czasem temperaturę lub głośność. Dodatek nie wysyła nagrania ani transkrypcji. Fabryczne usługi BMW mogą działać niezależnie.

Kod adaptowany z [BMW Voice](https://github.com/marilykinson-glitch/bmw-voice/tree/7e7a4e83cbc6c1dd8616a1b67ce83223e71f34b6/tools/bmw-voice). Zobacz NOTICE i LICENSE. Silnik [Vosk 0.3.45](https://pypi.org/project/vosk/0.3.45/) i [model vosk-model-small-pl-0.22](https://alphacephei.com/vosk/models) pobierane osobno.

## Testy lokalne

W katalogu voice-pl uruchom `node test.js`. Zestaw obejmuje 92 przypadki analizy tekstu, symulowane naciśnięcia przycisku, dwie skale Climate2, głośność, ograniczenia i brak potwierdzenia zapisu. Nie korzysta z samochodu, nagrań ani modelu Vosk. Nie potwierdza jakości rozpoznawania mowy ani zgodności sprzętowej.
