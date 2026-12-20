# Bimmer Voice PL 0.1.0

Eksperymentalny dodatek do MGU Store dla iDrive 7 SP18 (Linux x86_64). Kod powstał z myślą o F44. Nie został uruchomiony ani sprawdzony w samochodzie. To lokalny zestaw komend po polsku, bez konwersacji z ChatGPT i bez syntezy mowy. Sygnały dźwiękowe i ekran w Lab przekazują wynik.

## Instalacja i wyłączenie

1. Na postoju odśwież źródło BinsterPL/boika na gałęzi mgu-store. Zainstaluj osobno narzędzie **Bimmer Voice PL**. Pakiet wymaga mgu-deploy 0.7.11, mgu-python 1.0.2 oraz mgu-uplink 1.1.1 lub zgodnych nowszych wersji. Nie uruchamiaj równolegle innego zamiennika asystenta.
2. Zapewnij internet przez MGU Uplink na czas pobrania silnika Vosk i polskiego modelu (około 60 MB). Pliki pobiera osobny proces bez uprawnień roota przez HTTPS z files.pythonhosted.org i alphacephei.com. Przed rozpakowaniem sprawdzane są sumy SHA-256. Po błędzie usługa ponawia przygotowanie po dwóch minutach. Rozpoznawanie działa lokalnie.
3. Opcjonalnie zaktualizuj BimmerGPT Lab do 0.2.4 i otwórz **Głos i temperatura**. Brak widocznego stanu może oznaczać także ograniczenia dostępu aplikacji do /run. Ekran Lab nie jest wymagany do działania usługi.
4. Po komunikacie gotowości naciśnij i puść przycisk mikrofonu w ciągu 0,7 s. Dopiero po sygnale powiedz jedno krótkie polecenie. Każda kolejna wypowiedź wymaga nowego naciśnięcia. Dwa sygnały oznaczają zgodny odczyt. Niski dźwięk oznacza błąd lub brak potwierdzenia. Przed powtórzeniem sprawdź panel, bo samochód mógł wykonać polecenie mimo braku odpowiedzi.
5. Aby wyłączyć usługę, odinstaluj **Bimmer Voice PL** w MGU Store. Samo zamknięcie lub usunięcie Lab pozostawia usługę aktywną. Usunięcie dodatku nie cofa ustawień klimatyzacji i głośności.

## Komendy

| Powiedz | Efekt |
|---|---|
| Zimno mi / gorąco mi | Kierowca +1 / −1 °C |
| Zrób cieplej u pasażera | Pasażer +1 °C |
| Ustaw dwadzieścia jeden i pół w obu strefach | Obie strefy 21,5 °C |
| Ciszej / głośniej | Zmiana o 3 jednostki, podgłaśnianie najwyżej do 60 |
| Jeszcze trochę | Powtórzenie względnej zmiany w ciągu 30 s |
| Cofnij | Ostatnia potwierdzona zmiana do 2 min, jeśli odczyt nadal się zgadza |
| Anuluj | Brak nowej zmiany |

Zakres wyboru temperatury wynosi 18–28 °C. Cofnięcie odtwarza poprzedni odczyt. Ponowne krótkie naciśnięcie w trakcie rozpoznawania przerywa operację, ale nie odwróci już wysłanej zmiany. Program pomija komendy przy wykrytej rozmowie lub biegu wstecznym. To zależy od dostępności sygnałów. Brak zgodnego formatu Climate2 blokuje zapis temperatury.

## Ograniczenia

Usługa systemowa działa jako root od uruchomienia MGU. Korzysta z wewnętrznych interfejsów BMW, może kolidować z fabrycznym asystentem lub CarPlay i obciążać pamięć podczas ładowania modelu. Po krótkim kliknięciu próbuje przerwać fabryczną sesję głosową. Nie zmienia kodowania przycisku. Długie przytrzymanie nie uruchamia dodatku. Używaj na postoju. Przy braku sygnału nie zakładaj, że nagrywanie się rozpoczęło.

Mikrofon SmartX otwiera się na jedną wypowiedź do 3,8 s. Plik WAV w /run ma ograniczone prawa i jest usuwany po przetworzeniu oraz przy starcie. Status zawiera czas i komunikat, czasem temperaturę lub głośność. Dodatek nie wysyła nagrania ani transkrypcji. Fabryczne usługi BMW mogą działać niezależnie.

Kod adaptowany z [BMW Voice](https://github.com/marilykinson-glitch/bmw-voice/tree/7e7a4e83cbc6c1dd8616a1b67ce83223e71f34b6/tools/bmw-voice). Zobacz NOTICE i LICENSE. Silnik [Vosk 0.3.45](https://pypi.org/project/vosk/0.3.45/) i [model vosk-model-small-pl-0.22](https://alphacephei.com/vosk/models) pobierane osobno.
