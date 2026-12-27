## 0.7.4

Komputer: bardzo duże pliki pobierają się do końca mimo zrywającego się połączenia. Program sam wznawia pobieranie w tym samym miejscu tyle razy, ile trzeba, a na brakującą sieć czeka do pół godziny. Naprawione: z serwera, który nie pozwala wznawiać, zerwane pobieranie mogło zapisać uszkodzony plik, teraz zaczyna się od nowa.

Computer: very large files now finish even on an unstable connection. The app resumes from the same place as many times as needed and waits up to half an hour for the network. Fixed: from a server that does not support resuming, an interrupted download could leave a damaged file; it now starts again from the beginning.
