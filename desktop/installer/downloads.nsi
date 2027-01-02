; Instalator „Downloads by Paker” – NSIS 3, kodowanie UTF-8
Unicode true
ManifestDPIAware true
!define APPNAME "Downloads by Paker"
!define EXE "Downloads by Paker.exe"
!ifndef VERSION
  !define VERSION "0.7.13"
!endif
!ifndef SRCDIR
  !define SRCDIR "dist\win-unpacked"
!endif
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\PakerDownloads"

OutFile "Downloads-Setup-${VERSION}.exe"
InstallDir "$PROGRAMFILES64\Downloads by Paker"
InstallDirRegKey HKLM "${UNINSTKEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetCompressorDictSize 64
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "Instalator ${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright © 2026 PakerSoft (pakersoft.com) – licencja GPL v3"
VIAddVersionKey "CompanyName" "Paker"

!include "MUI2.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "skroty.nsh"
!include "wznowienie.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "welcome.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "header.bmp"
!define MUI_ABORTWARNING
!define MUI_LANGDLL_REGISTRY_ROOT "HKLM"
!define MUI_LANGDLL_REGISTRY_KEY "Software\Paker\Downloads"
!define MUI_LANGDLL_REGISTRY_VALUENAME "InstallerLanguage"

!define MUI_WELCOMEPAGE_TITLE "$(T_WELCOME)"
!define MUI_WELCOMEPAGE_TEXT "$(T_WELCOME_TEXT)"

!define MUI_PAGE_CUSTOMFUNCTION_SHOW WelcomeAnimShow
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE WelcomeAnimLeave
!insertmacro MUI_PAGE_WELCOME
Page custom LangPageShow LangPageLeave

; ───── animowany ekran powitalny (4 klatki, kolejność tam i z powrotem) ─────
Var AnimIdx
Var AnimImg
Function WelcomeAnimShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\wa1.bmp" "welcome-1.bmp"
  File "/oname=$PLUGINSDIR\wa2.bmp" "welcome-2.bmp"
  File "/oname=$PLUGINSDIR\wa3.bmp" "welcome-3.bmp"
  File "/oname=$PLUGINSDIR\wa4.bmp" "welcome-4.bmp"
  StrCpy $AnimIdx 0
  StrCpy $AnimImg ""
  ; Play only when Windows allows client-area animation.
  Push $0
  Push $1
  System::Call 'user32::SystemParametersInfoW(i 0x1042, i 0, *i .r0, i 0)i.r1'
  ${If} $1 != 0
  ${AndIf} $0 != 0
    ${NSD_CreateTimer} WelcomeAnimTick 200
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd
Function WelcomeAnimTick
  Push $0
  IntOp $AnimIdx $AnimIdx + 1
  ${If} $AnimIdx >= 6
    ${NSD_KillTimer} WelcomeAnimTick
    StrCpy $AnimIdx 0
  ${EndIf}
  ${If} $AnimIdx > 3
    IntOp $0 7 - $AnimIdx
  ${Else}
    IntOp $0 $AnimIdx + 1
  ${EndIf}
  ${If} $AnimImg != ""
    ${NSD_FreeImage} $AnimImg
  ${EndIf}
  ${NSD_SetStretchedImage} $mui.WelcomePage.Image "$PLUGINSDIR\wa$0.bmp" $AnimImg
  Pop $0
FunctionEnd
Function WelcomeAnimLeave
  ${NSD_KillTimer} WelcomeAnimTick
FunctionEnd

!insertmacro MUI_PAGE_LICENSE "license.txt"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES

!define MUI_FINISHPAGE_TITLE "$(T_FINISH)"
!define MUI_FINISHPAGE_TEXT "$(T_FINISH_TEXT)"
!define MUI_FINISHPAGE_RUN ""
!define MUI_FINISHPAGE_RUN_TEXT "$(T_RUN)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunAsUser
!define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishImgShow
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!define LP_FULL
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Polish"
!insertmacro MUI_LANGUAGE "German"
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "Italian"
!insertmacro MUI_LANGUAGE "PortugueseBR"
!insertmacro MUI_LANGUAGE "Dutch"
!insertmacro MUI_LANGUAGE "Czech"
!insertmacro MUI_LANGUAGE "Slovak"
!insertmacro MUI_LANGUAGE "Ukrainian"
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "Turkish"
!insertmacro MUI_LANGUAGE "SimpChinese"
!include "langpage.nsh"
!insertmacro MUI_RESERVEFILE_LANGDLL

LangString APPTITLE ${LANG_POLISH} "Pobieranie i Torrent by Paker"
LangString T_WELCOME ${LANG_POLISH} "Pobieranie i Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_POLISH} "Menedżer pobierania: kilka połączeń naraz dla jednego pliku, wznawianie przerwanych pobierań, kolejka, limit prędkości, weryfikacja sumy SHA-256 i dodawanie wielu adresów naraz. Na Androidzie korzysta z systemowego menedżera pobierań.$\r$\n$\r$\nProgram łączy się tylko z adresami, które sam dodasz i niczego nie wysyła do autora."
LangString T_FINISH_TEXT ${LANG_POLISH} "Pobieranie i Torrent by Paker jest zainstalowany.$\r$\n$\r$\nProgram łączy się tylko z adresami, które sam dodasz i niczego nie wysyła do autora."
LangString T_RUN ${LANG_POLISH} "Uruchom Pobieranie i Torrent by Paker"
LangString M_SHORTCUT ${LANG_POLISH} "pobierze wszystko, szybko"
LangString APPTITLE ${LANG_ENGLISH} "Downloader and Torrent by Paker"
LangString T_WELCOME ${LANG_ENGLISH} "Downloader and Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_ENGLISH} "Download manager: several connections for one file, resuming interrupted downloads, a queue, a speed limit, SHA-256 verification and adding many addresses at once. On Android it uses the system download manager.$\r$\n$\r$\nThe program connects only to addresses you add yourself and sends nothing to the author."
LangString T_FINISH_TEXT ${LANG_ENGLISH} "Downloader and Torrent by Paker is installed.$\r$\n$\r$\nThe program connects only to addresses you add yourself and sends nothing to the author."
LangString T_RUN ${LANG_ENGLISH} "Run Downloader and Torrent by Paker"
LangString M_SHORTCUT ${LANG_ENGLISH} "downloads everything, fast"
LangString APPTITLE ${LANG_GERMAN} "Downloader und Torrent by Paker"
LangString T_WELCOME ${LANG_GERMAN} "Downloader und Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_GERMAN} "Download-Manager: mehrere Verbindungen pro Datei, Fortsetzen unterbrochener Downloads, Warteschlange, Geschwindigkeitsbegrenzung, SHA-256-Prüfung und mehrere Adressen auf einmal. Unter Android wird der System-Downloadmanager genutzt.$\r$\n$\r$\nDas Programm verbindet sich nur mit Adressen, die Sie selbst hinzufügen, und sendet nichts an den Autor."
LangString T_FINISH_TEXT ${LANG_GERMAN} "Downloader und Torrent by Paker wurde installiert.$\r$\n$\r$\nDas Programm verbindet sich nur mit Adressen, die Sie selbst hinzufügen, und sendet nichts an den Autor."
LangString T_RUN ${LANG_GERMAN} "Downloader und Torrent by Paker starten"
LangString M_SHORTCUT ${LANG_GERMAN} "lädt alles herunter, schnell"
LangString APPTITLE ${LANG_FRENCH} "Téléchargement et Torrent by Paker"
LangString T_WELCOME ${LANG_FRENCH} "Téléchargement et Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_FRENCH} "Gestionnaire de téléchargement : plusieurs connexions par fichier, reprise des téléchargements interrompus, file d’attente, limite de vitesse, vérification SHA-256 et ajout de plusieurs adresses à la fois. Sous Android, il utilise le gestionnaire du système.$\r$\n$\r$\nLe programme ne se connecte qu’aux adresses que vous ajoutez et n’envoie rien à l’auteur."
LangString T_FINISH_TEXT ${LANG_FRENCH} "Téléchargement et Torrent by Paker est installé.$\r$\n$\r$\nLe programme ne se connecte qu’aux adresses que vous ajoutez et n’envoie rien à l’auteur."
LangString T_RUN ${LANG_FRENCH} "Lancer Téléchargement et Torrent by Paker"
LangString M_SHORTCUT ${LANG_FRENCH} "télécharge tout, vite"
LangString APPTITLE ${LANG_SPANISH} "Descargas y Torrent by Paker"
LangString T_WELCOME ${LANG_SPANISH} "Descargas y Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_SPANISH} "Gestor de descargas: varias conexiones por archivo, reanudación de descargas interrumpidas, cola, límite de velocidad, verificación SHA-256 y varias direcciones a la vez. En Android usa el administrador de descargas del sistema.$\r$\n$\r$\nEl programa solo se conecta a las direcciones que añadas tú y no envía nada al autor."
LangString T_FINISH_TEXT ${LANG_SPANISH} "Descargas y Torrent by Paker está instalado.$\r$\n$\r$\nEl programa solo se conecta a las direcciones que añadas tú y no envía nada al autor."
LangString T_RUN ${LANG_SPANISH} "Ejecutar Descargas y Torrent by Paker"
LangString M_SHORTCUT ${LANG_SPANISH} "descarga todo, rápido"
LangString APPTITLE ${LANG_ITALIAN} "Download e Torrent by Paker"
LangString T_WELCOME ${LANG_ITALIAN} "Download e Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_ITALIAN} "Gestore di download: più connessioni per file, ripresa dei download interrotti, coda, limite di velocità, verifica SHA-256 e aggiunta di più indirizzi insieme. Su Android usa il gestore di sistema.$\r$\n$\r$\nIl programma si connette solo agli indirizzi che aggiungi tu e non invia nulla all’autore."
LangString T_FINISH_TEXT ${LANG_ITALIAN} "Download e Torrent by Paker è installato.$\r$\n$\r$\nIl programma si connette solo agli indirizzi che aggiungi tu e non invia nulla all’autore."
LangString T_RUN ${LANG_ITALIAN} "Avvia Download e Torrent by Paker"
LangString M_SHORTCUT ${LANG_ITALIAN} "scarica tutto, in fretta"
LangString APPTITLE ${LANG_PORTUGUESEBR} "Transferências by Paker"
LangString T_WELCOME ${LANG_PORTUGUESEBR} "Transferências by Paker"
LangString T_WELCOME_TEXT ${LANG_PORTUGUESEBR} "Gestor de transferências: várias ligações por ficheiro, retoma de transferências interrompidas, fila, limite de velocidade, verificação SHA-256 e vários endereços de uma vez. No Android usa o gestor do sistema.$\r$\n$\r$\nO programa liga-se apenas aos endereços que adicionar e não envia nada ao autor."
LangString T_FINISH_TEXT ${LANG_PORTUGUESEBR} "Transferências by Paker foi instalado.$\r$\n$\r$\nO programa liga-se apenas aos endereços que adicionar e não envia nada ao autor."
LangString T_RUN ${LANG_PORTUGUESEBR} "Executar Transferências by Paker"
LangString M_SHORTCUT ${LANG_PORTUGUESEBR} "transfere tudo, depressa"
LangString APPTITLE ${LANG_DUTCH} "Downloader en Torrent by Paker"
LangString T_WELCOME ${LANG_DUTCH} "Downloader en Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_DUTCH} "Downloadmanager: meerdere verbindingen per bestand, onderbroken downloads hervatten, wachtrij, snelheidslimiet, SHA-256-controle en meerdere adressen tegelijk toevoegen. Op Android wordt de systeemdownloadmanager gebruikt.$\r$\n$\r$\nHet programma maakt alleen verbinding met adressen die u zelf toevoegt en stuurt niets naar de auteur."
LangString T_FINISH_TEXT ${LANG_DUTCH} "Downloader en Torrent by Paker is geïnstalleerd.$\r$\n$\r$\nHet programma maakt alleen verbinding met adressen die u zelf toevoegt en stuurt niets naar de auteur."
LangString T_RUN ${LANG_DUTCH} "Downloader en Torrent by Paker starten"
LangString M_SHORTCUT ${LANG_DUTCH} "downloadt alles, snel"
LangString APPTITLE ${LANG_CZECH} "Stahování a Torrent by Paker"
LangString T_WELCOME ${LANG_CZECH} "Stahování a Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_CZECH} "Správce stahování: více spojení na soubor, navázání přerušených stahování, fronta, omezení rychlosti, ověření SHA-256 a přidání více adres najednou. V Androidu používá systémového správce.$\r$\n$\r$\nProgram se připojuje jen k adresám, které sami přidáte, a nic neodesílá autorovi."
LangString T_FINISH_TEXT ${LANG_CZECH} "Stahování a Torrent by Paker je nainstalován.$\r$\n$\r$\nProgram se připojuje jen k adresám, které sami přidáte, a nic neodesílá autorovi."
LangString T_RUN ${LANG_CZECH} "Spustit Stahování a Torrent by Paker"
LangString M_SHORTCUT ${LANG_CZECH} "stáhne vše, rychle"
LangString APPTITLE ${LANG_SLOVAK} "Sťahovanie a Torrent by Paker"
LangString T_WELCOME ${LANG_SLOVAK} "Sťahovanie a Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_SLOVAK} "Správca sťahovania: viac spojení na súbor, pokračovanie prerušených sťahovaní, fronta, obmedzenie rýchlosti, overenie SHA-256 a pridanie viacerých adries naraz. V Androide používa systémového správcu.$\r$\n$\r$\nProgram sa pripája len k adresám, ktoré sami pridáte, a nič neodosiela autorovi."
LangString T_FINISH_TEXT ${LANG_SLOVAK} "Sťahovanie a Torrent by Paker je nainštalovaný.$\r$\n$\r$\nProgram sa pripája len k adresám, ktoré sami pridáte, a nič neodosiela autorovi."
LangString T_RUN ${LANG_SLOVAK} "Spustiť Sťahovanie a Torrent by Paker"
LangString M_SHORTCUT ${LANG_SLOVAK} "stiahne všetko, rýchlo"
LangString APPTITLE ${LANG_UKRAINIAN} "Завантаження й Torrent by Paker"
LangString T_WELCOME ${LANG_UKRAINIAN} "Завантаження й Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_UKRAINIAN} "Менеджер завантажень: кілька з’єднань на файл, докачування перерваних завантажень, черга, обмеження швидкості, перевірка SHA-256 і додавання багатьох адрес одразу. В Android використовує системний менеджер.$\r$\n$\r$\nПрограма з’єднується лише з адресами, які ви додасте самі, і нічого не надсилає автору."
LangString T_FINISH_TEXT ${LANG_UKRAINIAN} "Завантаження й Torrent by Paker встановлено.$\r$\n$\r$\nПрограма з’єднується лише з адресами, які ви додасте самі, і нічого не надсилає автору."
LangString T_RUN ${LANG_UKRAINIAN} "Запустити Завантаження й Torrent by Paker"
LangString M_SHORTCUT ${LANG_UKRAINIAN} "завантажить усе, швидко"
LangString APPTITLE ${LANG_RUSSIAN} "Загрузки и Torrent by Paker"
LangString T_WELCOME ${LANG_RUSSIAN} "Загрузки и Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_RUSSIAN} "Менеджер загрузок: несколько соединений на файл, докачка прерванных загрузок, очередь, ограничение скорости, проверка SHA-256 и добавление многих адресов сразу. В Android использует системный менеджер.$\r$\n$\r$\nПрограмма подключается только к адресам, которые вы добавите сами, и ничего не отправляет автору."
LangString T_FINISH_TEXT ${LANG_RUSSIAN} "Загрузки и Torrent by Paker установлен.$\r$\n$\r$\nПрограмма подключается только к адресам, которые вы добавите сами, и ничего не отправляет автору."
LangString T_RUN ${LANG_RUSSIAN} "Запустить Загрузки и Torrent by Paker"
LangString M_SHORTCUT ${LANG_RUSSIAN} "загрузит всё, быстро"
LangString APPTITLE ${LANG_TURKISH} "İndirme ve Torrent by Paker"
LangString T_WELCOME ${LANG_TURKISH} "İndirme ve Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_TURKISH} "İndirme yöneticisi: dosya başına birden çok bağlantı, yarım kalan indirmeleri sürdürme, sıra, hız sınırı, SHA-256 doğrulaması ve birçok adresi birden ekleme. Android’de sistem indirme yöneticisini kullanır.$\r$\n$\r$\nProgram yalnızca sizin eklediğiniz adreslere bağlanır ve yazara hiçbir şey göndermez."
LangString T_FINISH_TEXT ${LANG_TURKISH} "İndirme ve Torrent by Paker yüklendi.$\r$\n$\r$\nProgram yalnızca sizin eklediğiniz adreslere bağlanır ve yazara hiçbir şey göndermez."
LangString T_RUN ${LANG_TURKISH} "İndirme ve Torrent by Paker uygulamasını çalıştır"
LangString M_SHORTCUT ${LANG_TURKISH} "her şeyi hızlıca indirir"
LangString APPTITLE ${LANG_SIMPCHINESE} "下载与 Torrent by Paker"
LangString T_WELCOME ${LANG_SIMPCHINESE} "下载与 Torrent by Paker"
LangString T_WELCOME_TEXT ${LANG_SIMPCHINESE} "下载管理器：单个文件多连接、断点续传、队列、速度限制、SHA-256 校验，可一次添加多个地址。在 Android 上使用系统下载管理器。$\r$\n$\r$\n程序只会连接您自己添加的地址，不会向作者发送任何内容。"
LangString T_FINISH_TEXT ${LANG_SIMPCHINESE} "下载与 Torrent by Paker 已安装。$\r$\n$\r$\n程序只会连接您自己添加的地址，不会向作者发送任何内容。"
LangString T_RUN ${LANG_SIMPCHINESE} "运行 下载与 Torrent by Paker"
LangString M_SHORTCUT ${LANG_SIMPCHINESE} "快速下载一切"
Name "$(APPTITLE)"
BrandingText "$(APPTITLE) ${VERSION}"
LangString T_FINISH ${LANG_POLISH} "Gotowe"
LangString T_FINISH ${LANG_ENGLISH} "Done"
LangString M_X64 ${LANG_POLISH} "Ten program wymaga 64-bitowego Windows 10 lub 11."
LangString M_X64 ${LANG_ENGLISH} "This program requires 64-bit Windows 10 or 11."

LangString T_FINISH ${LANG_GERMAN} "Fertig"
LangString M_X64 ${LANG_GERMAN} "Dieses Programm benötigt Windows 10 oder 11 (64 Bit)."
LangString T_FINISH ${LANG_FRENCH} "Terminé"
LangString M_X64 ${LANG_FRENCH} "Ce programme nécessite Windows 10 ou 11 en 64 bits."
LangString T_FINISH ${LANG_SPANISH} "Listo"
LangString M_X64 ${LANG_SPANISH} "Este programa requiere Windows 10 u 11 de 64 bits."
LangString T_FINISH ${LANG_ITALIAN} "Fine"
LangString M_X64 ${LANG_ITALIAN} "Questo programma richiede Windows 10 o 11 a 64 bit."
LangString T_FINISH ${LANG_PORTUGUESEBR} "Concluído"
LangString M_X64 ${LANG_PORTUGUESEBR} "Este programa requer Windows 10 ou 11 de 64 bits."
LangString T_FINISH ${LANG_DUTCH} "Klaar"
LangString M_X64 ${LANG_DUTCH} "Dit programma vereist 64-bits Windows 10 of 11."
LangString T_FINISH ${LANG_CZECH} "Hotovo"
LangString M_X64 ${LANG_CZECH} "Tento program vyžaduje 64bitový Windows 10 nebo 11."
LangString T_FINISH ${LANG_SLOVAK} "Hotovo"
LangString M_X64 ${LANG_SLOVAK} "Tento program vyžaduje 64-bitový Windows 10 alebo 11."
LangString T_FINISH ${LANG_UKRAINIAN} "Готово"
LangString M_X64 ${LANG_UKRAINIAN} "Для програми потрібна 64-бітна Windows 10 або 11."
LangString T_FINISH ${LANG_RUSSIAN} "Готово"
LangString M_X64 ${LANG_RUSSIAN} "Для программы нужна 64-разрядная Windows 10 или 11."
LangString T_FINISH ${LANG_TURKISH} "Bitti"
LangString M_X64 ${LANG_TURKISH} "Bu program 64 bit Windows 10 veya 11 gerektirir."
LangString T_FINISH ${LANG_SIMPCHINESE} "完成"
LangString M_X64 ${LANG_SIMPCHINESE} "本程序需要 64 位 Windows 10 或 11。"

; Uruchomienie programu na koncie użytkownika (bez uprawnień administratora) – przez Eksploratora.
Function RunAsUser
  Exec '"$WINDIR\explorer.exe" "$INSTDIR\${EXE}"'
FunctionEnd

Var FinImg
Function FinishImgShow
  InitPluginsDir
  File "/oname=$PLUGINSDIR\fin.bmp" "welcome.bmp"
  ${NSD_SetStretchedImage} $mui.FinishPage.Image "$PLUGINSDIR\fin.bmp" $FinImg
FunctionEnd

Section "Program" SecMain
  SectionIn RO
  SetShellVarContext all
  ; zamknij działającą wersję (aktualizacja)
  !insertmacro PakerZapiszPrace "Downloads by Paker"
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 400
  ; folder instalacji zawsze kończy się na „Downloads by Paker” – odinstalowanie nie usunie cudzych plików
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "Downloads by Paker"
    StrCpy $INSTDIR "$INSTDIR\Downloads by Paker"
  ${EndIf}
  SetOutPath "$INSTDIR"
  ; stary interfejs usuwany, by nie zostały nieużywane pliki po aktualizacji
  Delete "$INSTDIR\Uninstall Downloads by Paker.exe"
  Delete "$DESKTOP\Downloads by Paker.lnk"
  File /r /x "*.pdb" "${SRCDIR}\*.*"
  File "license.txt"
  WriteUninstaller "$INSTDIR\Odinstaluj.exe"

  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" "" "$INSTDIR\${EXE}"
  ; pliki .torrent: dwuklik otwiera je w tym programie (gdy nie zajmuje się nimi inny program)
  WriteRegStr HKLM "Software\Classes\PakerDownloads.torrent" "" "Torrent"
  WriteRegStr HKLM "Software\Classes\PakerDownloads.torrent\DefaultIcon" "" '"$INSTDIR\${EXE}",0'
  WriteRegStr HKLM "Software\Classes\PakerDownloads.torrent\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKLM "Software\Classes\.torrent\OpenWithProgids" "PakerDownloads.torrent" ""
  WriteRegStr HKLM "Software\Classes\.torrent" "Content Type" "application/x-bittorrent"
  ReadRegStr $0 HKLM "Software\Classes\.torrent" ""
  ${If} $0 == ""
    WriteRegStr HKLM "Software\Classes\.torrent" "" "PakerDownloads.torrent"
  ${EndIf}
  WriteRegStr HKLM "Software\Paker\Downloads\Capabilities" "ApplicationName" "$(APPTITLE)"
  WriteRegStr HKLM "Software\Paker\Downloads\Capabilities" "ApplicationDescription" "$(APPTITLE)"
  WriteRegStr HKLM "Software\Paker\Downloads\Capabilities\FileAssociations" ".torrent" "PakerDownloads.torrent"
  WriteRegStr HKLM "Software\RegisteredApplications" "Downloads by Paker" "Software\Paker\Downloads\Capabilities"
  Delete "$SMPROGRAMS\Descargas by Paker.lnk"
  Delete "$SMPROGRAMS\Download by Paker.lnk"
  Delete "$SMPROGRAMS\Downloads by Paker.lnk"
  Delete "$SMPROGRAMS\Pobieranie by Paker.lnk"
  Delete "$SMPROGRAMS\Stahování by Paker.lnk"
  Delete "$SMPROGRAMS\Sťahovanie by Paker.lnk"
  Delete "$SMPROGRAMS\Transferências by Paker.lnk"
  Delete "$SMPROGRAMS\Téléchargements by Paker.lnk"
  Delete "$SMPROGRAMS\İndirmeler by Paker.lnk"
  Delete "$SMPROGRAMS\Завантаження by Paker.lnk"
  Delete "$SMPROGRAMS\Загрузки by Paker.lnk"
  Delete "$SMPROGRAMS\下载 by Paker.lnk"
  Delete "$SMPROGRAMS\Pobieranie i Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader and Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader und Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Téléchargement et Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Descargas y Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Download e Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Transferências e Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader en Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Stahování a Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Sťahovanie a Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Завантаження й Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Загрузки и Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\İndirme ve Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\下载与 Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloads by Paker.lnk"
  CreateShortCut "$SMPROGRAMS\$(APPTITLE).lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0 SW_SHOWNORMAL "" "$(M_SHORTCUT)"

  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "$(APPTITLE)"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\${EXE},0"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "pakersoft.com"
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Odinstaluj.exe"'
  WriteRegStr HKLM "${UNINSTKEY}" "QuietUninstallString" '"$INSTDIR\Odinstaluj.exe" /S'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" "$0"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

; po cichej aktualizacji z programu (/S /RUN) – uruchom nową wersję na koncie użytkownika
Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/RUN" $R1
  ${IfNot} ${Errors}
    Exec '"$WINDIR\explorer.exe" "$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Function .onInit
  Call LangParse
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "$(M_X64)"
    Abort
  ${EndIf}
  SetRegView 64
FunctionEnd

Function un.onInit
  !insertmacro MUI_UNGETLANGUAGE
  SetRegView 64
FunctionEnd

Section "Uninstall"
  SetShellVarContext all
  nsExec::Exec 'taskkill /im "${EXE}" /f'
  Sleep 300
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}"
  DeleteRegKey HKLM "Software\Paker\Downloads"
  ; pliki .torrent: znikają tylko wpisy tego programu
  DeleteRegValue HKLM "Software\RegisteredApplications" "Downloads by Paker"
  DeleteRegValue HKLM "Software\Classes\.torrent\OpenWithProgids" "PakerDownloads.torrent"
  ReadRegStr $0 HKLM "Software\Classes\.torrent" ""
  ${If} $0 == "PakerDownloads.torrent"
    DeleteRegValue HKLM "Software\Classes\.torrent" ""
  ${EndIf}
  DeleteRegKey HKLM "Software\Classes\PakerDownloads.torrent"
  ReadRegStr $0 HKCU "Software\Classes\.torrent" ""
  ${If} $0 == "PakerDownloads.torrent"
    DeleteRegValue HKCU "Software\Classes\.torrent" ""
  ${EndIf}
  DeleteRegKey HKCU "Software\Classes\PakerDownloads.torrent"
  ; linki magnet: usuwamy tylko wtedy, gdy wskazują na ten program
  ReadRegStr $0 HKCU "Software\Classes\magnet\shell\open\command" ""
  ${If} $0 == '"$INSTDIR\${EXE}" "%1"'
    DeleteRegKey HKCU "Software\Classes\magnet"
  ${EndIf}
  !insertmacro PakerUsunSkroty "$INSTDIR\${EXE}" all
  Delete "$SMPROGRAMS\Descargas by Paker.lnk"
  Delete "$SMPROGRAMS\Download by Paker.lnk"
  Delete "$SMPROGRAMS\Downloads by Paker.lnk"
  Delete "$SMPROGRAMS\Pobieranie by Paker.lnk"
  Delete "$SMPROGRAMS\Stahování by Paker.lnk"
  Delete "$SMPROGRAMS\Sťahovanie by Paker.lnk"
  Delete "$SMPROGRAMS\Transferências by Paker.lnk"
  Delete "$SMPROGRAMS\Téléchargements by Paker.lnk"
  Delete "$SMPROGRAMS\İndirmeler by Paker.lnk"
  Delete "$SMPROGRAMS\Завантаження by Paker.lnk"
  Delete "$SMPROGRAMS\Загрузки by Paker.lnk"
  Delete "$SMPROGRAMS\下载 by Paker.lnk"
  Delete "$SMPROGRAMS\Pobieranie i Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader and Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader und Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Téléchargement et Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Descargas y Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Download e Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Transferências e Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloader en Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Stahování a Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Sťahovanie a Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Завантаження й Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Загрузки и Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\İndirme ve Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\下载与 Torrent by Paker.lnk"
  Delete "$SMPROGRAMS\Downloads by Paker.lnk"
  !include "uninstall-files.nsh"
  Delete "$INSTDIR\Odinstaluj.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKLM "${UNINSTKEY}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
