# BimmerGPT Lab 0.1.0 • F44 iDrive 7

Eksperymentalna aplikacja na postój. Testy wykonano na komputerze. Nie sprawdzono instalacji w samochodzie z 03/2021.30. Aplikacja nie używa mikrofonu, Carly ani sieci. Nie steruje głosem i nie zmienia ustawień audio. W tej wersji przekazujesz wyniki do ChatGPT ręcznie.

## Instalacja z GitHuba

W MGU Store wybierz źródło BinsterPL/boika i gałąź mgu-store. Odśwież listę i wybierz BimmerGPT Lab. Ta aplikacja działa niezależnie od BOIKA badge. Jeśli Store zgłosi niezgodność, zachowaj komunikat i przerwij instalację. Aplikację można usunąć przez Uninstall.

## Próba HiFi

Wybierz Skan HiFi, poczekaj na odczyt, zrób zdjęcie. Dalej pokazuje następne strony. Pierwsza liczba to identyfikator wyjścia, kolejna to typ parametru. Nazw parametrów nie przypisano z góry. Aplikacja pyta o maksymalnie osiem wyjść. Znak zapytania oznacza brak jednej z wartości. Błąd odczytu nie jest kodem usterki.

Zanotuj poziom basu. W fabrycznym menu BMW zmniejsz go o jeden stopień, pozostawiając to samo źródło. Wróć i powtórz skan. Zrób zdjęcie zmian. Przywróć bas i powtórz test. Powtarzalna zmiana w obie strony pomaga zidentyfikować regulator. Po wyjściu ostatni niepusty odczyt zostaje w pliku audio-last.json w katalogu danych aplikacji. Przy ponownym uruchomieniu jest używany do porównania przez 30 minut od zapisu. Następny udany odczyt go zastępuje.

Rolka pokazuje trzy ostatnie zdarzenia prawej rolki i przycisku menu, jeśli MGU je zgłasza. Ponowne wybranie Rolka na tym ekranie zeruje licznik. Sterowanie fabryczne pozostaje aktywne. Poradnik i Dalej prowadzą przez odsłuch.

## AudioLab.html

Otwórz na komputerze w aktualnej przeglądarce. Nagraj na postoju ten sam fragment przy niskiej głośności w dwóch ustawieniach, najlepiej drugim telefonem. Wczytaj A i B, do 90 sekund i 30 MB każdy. Analiza obejmuje pierwszych 30 sekund i dwa kanały. Detektor porównuje skoki próbek w oknach 10 ms z sąsiednimi oknami. Znaczniki mogą wskazać również perkusję i zakłócenia mikrofonu. Wybierz czas, aby odsłuchać. Skopiuj raport do czatu i dołącz zdjęcia odczytów. Sam raport nie zawiera dźwięku.

## Projekt dla GitHuba

Uruchom poniższe polecenia w katalogu bimmergpt.

Testy wymagają Node.js 18+ i Pythona 3.10+.

    node test.js
    python3 kit/tools/build.py f44_bimmergpt
    node kit/tools/preview.js dist/f44_bimmergpt preview render BTN_AUDIO render

Dołączone elementy kit pochodzą z https://github.com/cauliflowermossgrape/idrive7-apps (7f21a0d8f4f043e51d8e904e40362481eff48cce, MIT, patrz LICENSE). Zmieniony build.py oznacza pakiet jako ID7 i pomija SDK BMW. MGU Store uzupełnia SDK z jednostki podczas instalacji tgz. Nie używaj surowego katalogu dist do ręcznej instalacji. Format sklepu opisano w https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md. Odczyty audio opracowano na podstawie interfejsu używanego w https://github.com/timokhin/id7-eq-config. Ten projekt nie jest produktem BMW ani OpenAI.
