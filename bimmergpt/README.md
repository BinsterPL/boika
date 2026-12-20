# BimmerGPT Lab 0.2.6 • BMW F44 z iDrive 7

Eksperymentalna wersja na postój. Lokalnie uruchomiono testy Lab i zbudowano pakiet 0.2.6. Zgodność z F44 218d z wersją 03/2021.30 wymaga próby w samochodzie. Zwykły skan wykonuje wyłącznie odczyt. Funkcja testu basu może zmienić jeden parametr po ręcznej kalibracji i dwukrotnym potwierdzeniu.

## Instalacja w samochodzie

W MGU Store wybierz BinsterPL/boika, gałąź mgu-store. Odśwież źródło i zainstaluj lub zaktualizuj BimmerGPT Lab. Jeżeli Store zgłosi niezgodność, zapisz komunikat i przerwij próbę. Usunięcie aplikacji przez Uninstall nie cofa zmian basu. BOIKA badge i adapter Carly nie są wymagane.

## 07 – Test trzasków

Na postoju zanotuj ustawienia, ścisz muzykę i wybierz 10 sekund utworu, w których słyszysz trzask. Przez cały test zachowaj tę samą głośność, źródło i fragment. W menu przejdź do 07 przyciskiem Dalej i naciśnij Wybierz.

1. Wybierz odczyt. Posłuchaj fragmentu. Dalej przełącza odpowiedź „Słyszę trzaski” / „Brak trzasków”. Wybierz zatwierdza.
2. Ustaw ręcznie w BMW sam bas na zero. Wróć do 07, odczytaj wartości i powtórz odsłuch.
3. Zostaw bas na zero. Ustaw ręcznie wysokie tony na zero i powtórz krok. Wybierz na ekranie wyniku otwiera raport QR. Wynik opiera się na Twoich odpowiedziach. Aplikacja nie nagrywa kabiny.

Wyniki są prezentowane w kolejności 1/2 i 1/3. Test sprawdza, czy pojedyncze zmiany odpowiadają oczekiwanym parametrom. Wartości są surowe, nie w decybelach. Nie zmieniaj innych opcji podczas pomiaru. Jeśli inne pola też się zmienią lub suwak działa w innej skali, skorzystaj z porównania ręcznego. Jeśli któryś suwak był na zerze, nie można potwierdzić jego działania. Aplikacja wyłącza wtedy zapis profili.

Na ekranie wyniku Dalej pozwala wybrać sąsiednią zmierzoną parę wartości. Ścisz muzykę i potwierdź dwukrotnie przez Wybierz w ciągu 10 sekund. Każde przejście dotyczy jednego suwaka. Wymaga pełnej zgodności bieżących odczytów i zerowej prędkości. Powrót z obu zer do początkowej pary wymaga dwóch przejść, najpierw wysokie, potem bas. Możesz też przywrócić suwaki ręcznie w menu BMW. Po błędzie sprawdź oba suwaki w BMW. Wyjście, anulowanie, reset lub upływ 20 minut nie przywracają ich automatycznie. Niedokończone odczyty są przechowywane lokalnie w pop-test.json. Po zakończeniu testu i zamknięciu procesu aplikacji nie ma automatycznego wznowienia zapisu.

## Głos i temperatura

Na postoju otwórz **06 – Głos i temperatura**. Pierwszy ekran pokazuje stan [Bimmer Voice PL](../voice-pl/README.md). Ten opcjonalny dodatek instaluje się osobno i działa jako root. Może używać mikrofonu, zmieniać temperaturę oraz głośność. Sam Lab tylko pokazuje stan asystenta. Dalej przełącza osiem stron z przykładami. Po ostatniej stronie otwiera katalog MGU. Aplikacja sama szuka nazw funkcji w udostępnionym przez samochód katalogu. Korzysta z informacji dostępnych podczas instalacji, a gdy ich brakuje, ponawia odczyt podczas otwierania tej sekcji. Nie wymaga SSH, laptopa, nagrywania głosu ani przestawiania klimatyzacji. Gdy system nie udostępnia katalogu lub brak pasujących nazw, aplikacja wyświetli odpowiedni komunikat.

Kod QR zawiera wyłącznie nazwy interfejsów, pól i operacji oraz oznaczenia dostępu. Nie zawiera wartości sygnałów, numeru VIN ani nagrań. Nie jest wysyłany automatycznie. Jeśli stron jest więcej, Dalej przełącza kody. Wybierz otwiera dotychczasowe szczegóły. Menu wraca do listy.

Oznaczenia M i E opisują metody i zdarzenia. F oznacza pole z opcjonalnymi flagami r (odczyt), s (powiadomienia), w (setter). To opis katalogu, nie potwierdzenie uprawnień. Wyszukiwanie po nazwach może pominąć funkcje lub znaleźć niepowiązane wpisy. Aplikacja nie przechwytuje przycisku głosowego, nie nagrywa kabiny ani nie wysyła poleceń do klimatyzacji.

## Obsługa

- Menu przywraca listę. Dalej przesuwa zaznaczenie. Wybierz uruchamia funkcję. Skan HiFi działa też bezpośrednio.
- Skan odczytuje maksymalnie osiem wyjść i porównuje je z ostatnim odczytem. Pierwsza liczba to wyjście, druga to typ parametru. Znak zapytania oznacza brak jednej z wartości. Błąd odczytu nie jest kodem usterki. Ostatnie wartości zapisują się w danych aplikacji w audio-last.json. Przy starcie uwzględniane są odczyty z ostatnich 30 minut.
- Po skanie naciśnij Wybierz, aby wyświetlić tekstowy QR. Zawiera opis objawu, do 12 parametrów i skrót pierwszej strony zmian. Odczytaj tekst czytnikiem QR i wklej do ChatGPT albo do pola pytania w Audio Lab. Możesz też przesłać zdjęcie ekranu. Sam skan niczego nie wysyła.
- Test rolki pokazuje trzy ostatnie zdarzenia. Dalej zeruje licznik. Sterowanie fabryczne pozostaje aktywne. Moduł nie przejmuje mikrofonu. Rozmowa przez CarPlay jest oddzielną funkcją aplikacji ChatGPT na iPhonie. Nie ma połączenia z przyciskami zapisu w tej aplikacji.
- Poradnik prowadzi przez sześć kroków odsłuchu.

## Test basu

Na postoju zaciągnij hamulec postojowy, ścisz muzykę i zapisz pozycję basu w fabrycznym menu. Używaj tego samego źródła. Nie zmieniaj innych parametrów.

1. W menu wybierz kalibrację. Naciśnij Wybierz, aby pobrać punkt wyjścia.
2. W ustawieniach BMW zmniejsz tylko bas o jeden stopień. Wróć do kalibracji i naciśnij Wybierz.
3. Przywróć poprzedni bas w BMW, wróć i naciśnij Wybierz.
4. Wymagany jest pełny odczyt, jedna zmiana 1/2 o minus jeden w zakresie od -12 do 12 i powrót wszystkich wartości. Identyfikator pochodzi z innej konfiguracji audio. Sekwencja daje wskazówkę, nie dowodzi znaczenia parametru. Jeśli zmieniono coś innego, przerwij.
5. Przygotuj obniżenie przyciskiem Wybierz i potwierdź drugim naciśnięciem w ciągu 10 s. Aplikacja ponownie sprawdza wartości, wymaga odczytu zerowej prędkości, wysyła zmianę i odczytuje wynik. Nie wykonuje automatycznych ponowień.
6. Sprawdź poziom w fabrycznym menu. Po odsłuchu użyj dwukrotnie Wybierz na ekranie przywracania. Dalej anuluje sesję bez cofania zmiany. Po błędzie, restarcie, przerwaniu lub przekroczeniu 10 minut sprawdź i przywróć bas ręcznie. Odczyty z pierwszych dwóch kroków są wznawiane przez maksymalnie 10 minut. Po ponownym uruchomieniu aplikacji uprawnienie do zmiany i potwierdzenie nie są zachowywane.

## Audio Lab na komputerze

Otwórz AudioLab.html w nowoczesnej przeglądarce. Wczytaj dwa nagrania tego samego fragmentu albo użyj przycisku nagrywania, jeżeli przeglądarka udostępnia mikrofon. Do nagrywania zalecany jest serwer lokalny opisany poniżej. A i B powinny pochodzić z tej samej pozycji i głośności. Limit pliku wynosi 90 s i 30 MB. Analiza obejmuje pierwszych 30 s i maksymalnie dwa kanały. Detektor porównuje skoki próbek w oknach 10 ms z sąsiednimi oknami. Impuls może pochodzić z perkusji, nagrania lub przesterowania mikrofonu. Odsłuchaj zaznaczone momenty. Dźwięki testowe grają przez wyjście komputera. Lewy lub prawy kanał może obejmować kilka głośników samochodu.

### Opcjonalny czat z dyktowaniem

Wymaga Node.js 20+ i płatnego dostępu do OpenAI API. Na komputerze ustaw OPENAI_API_KEY w lokalnym środowisku procesu. Nie umieszczaj klucza w repozytorium, w pliku HTML ani w samochodzie. Uruchom w katalogu bimmergpt polecenie `node assistant.js` i otwórz http://127.0.0.1:8787 na tym samym komputerze. Bez klucza działa analiza i kopiowanie raportu. Zamknięcie serwera przez Ctrl+C kończy dostęp.

Wybierz Dyktuj lub wpisz pytanie, sprawdź tekst i kliknij Zapytaj. Do OpenAI trafia tekst raportu, pytanie i ostatnia część rozmowy. Nagrania testowe pozostają lokalne. Obsługa dyktowania i odczytu zależy od przeglądarki i może korzystać z usług dostawcy przeglądarki. Wyczyść rozmowę usuwa lokalną historię pytań. Asystent nie może wysłać polecenia do samochodu.

## Testy i kompilacja

W katalogu bimmergpt uruchom:

    node test.js
    python3 kit/tools/build.py f44_bimmergpt
    node kit/tools/preview.js dist/f44_bimmergpt preview render

Testy korzystają z zastępczego interfejsu MGU oraz atrap odpowiedzi API. Nie wymagają klucza.

Kit pochodzi z https://github.com/cauliflowermossgrape/idrive7-apps (7f21a0d8f4f043e51d8e904e40362481eff48cce, MIT, patrz LICENSE). Zmieniony build.py oznacza pakiet jako ID7 i pomija SDK BMW. MGU Store uzupełnia SDK z jednostki. Format sklepu opisano w https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md. Interfejs audio opisuje https://github.com/timokhin/id7-eq-config. Projekt niezależny od BMW i OpenAI.
