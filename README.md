# Pobieranie by Paker / Downloads by Paker — pobierze wszystko, szybko

[English](README.en.md)

Menedżer pobierania z rodziny Paker.

| Funkcja | Windows / Linux | Android |
|---|:--:|:--:|
| Wiele połączeń na plik (1/2/4/8) | ✔ | — (menedżer systemowy) |
| Wstrzymywanie i wznawianie, także po restarcie | ✔ | — |
| Kolejka i limit jednoczesnych pobierań | ✔ | ✔ (system) |
| Limit prędkości | ✔ | — |
| Weryfikacja SHA-256 | ✔ | — |
| Wiele adresów naraz | ✔ | ✔ |

## Jak to działa
- Adresy: tylko `http` i `https`. Przekierowania (do 5) są śledzone, a zejście z `https` na `http` jest blokowane.
- Serwer z obsługą `Range` – plik jest dzielony na segmenty pobierane równolegle do pliku `.part` i składany bez kopiowania. Serwer bez `Range` – jedno połączenie.
- Stan (także postęp segmentów) jest zapisywany; po ponownym uruchomieniu pobieranie wznawia się od miejsca przerwania, o ile plik na serwerze się nie zmienił (porównujemy rozmiar i ETag).
- Nazwa pliku pochodzi z nagłówka `Content-Disposition` lub z adresu i jest czyszczona z niedozwolonych znaków; istniejący plik nie jest nadpisywany (dodajemy ` (1)`).
- Folder docelowy wybierasz w oknie systemowym; program nie przyjmuje ścieżek z interfejsu.

## Czego tu nie ma
Nie pobieramy z serwisów wideo ani przez torrenty. Pamiętaj o prawach autorskich pobieranych treści.

## Prywatność
Program łączy się z adresami, które dodasz, oraz z pakersoft.com po listę innych programów Paker na dolny pasek. Nie wysyła niczego do autora.

## Uruchomienie
- Komputer: `cd desktop && npm install && npm run sync && npm start`
- Android: `./sync.sh && cd android && gradle assembleDebug` (JDK 17 + Android SDK)
- Testy: `node tests/test.js`

## Wydanie
Wypchnij tag `vX.Y.Z` — workflow `Release` zbuduje instalator Windows (`Downloads-Windows.exe`), AppImage i APK.

Licencja: GPL v3.
