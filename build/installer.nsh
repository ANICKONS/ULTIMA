; ULTIMA 2: дополнения к штатному установщику electron-builder (NSIS). Само окно установки и
; удаления — setup/ (C# + WebView2): оно запускает этот установщик без интерфейса (/S).
;
; 1. Обновление поверх 1.x. Перед установкой NSIS запускает деинсталлятор прошлой версии, а
;    деинсталлятор 1.x вместе с собой удаляет любую Ollama (DATA-4). Для 1.x его не запускаем:
;    убираем ссылку на него из реестра, а папку 1.x удаляем сами, как сделал бы он, но без
;    Ollama, моделей и данных пользователя. Работает и в окне setup/, и при обновлении из 1.x.
; 2. Ключ --no-start-menu-shortcut (окно setup/): без ярлыка в меню «Пуск».
; 3. Удаление из «Параметров Windows» открывает окно удаления (resources\uninstall). Без
;    интерфейса (/S: обновления и само окно удаления) и с ключом --classic работает штатное.
;
; makensis собирает с -WX: любое предупреждение (например, неиспользуемая функция) — ошибка.
; Поэтому функции установщика спрятаны от прохода, который собирает деинсталлятор.

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var ultimaLegacy
    Var ultimaLegacyDir

    ; Есть ли установленная 1.x. Если да — её деинсталлятор не запустится.
    Function ultimaLegacyGuard
      ${If} $ultimaLegacy != ""
        Return
      ${EndIf}
      StrCpy $ultimaLegacy "0"
      Push $0
      Push $1
      ReadRegStr $0 HKLM "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      StrCpy $1 $0 2
      ${If} $1 == "1."
        StrCpy $ultimaLegacy "1"
      ${EndIf}
      ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
      StrCpy $1 $0 2
      ${If} $1 == "1."
        StrCpy $ultimaLegacy "1"
      ${EndIf}
      ; 1.x переименовывала деинсталлятор в Uninstall.exe и записывала его ещё и в HKCU, без
      ; версии. В 2.x деинсталлятор называется «Uninstall ULTIMA.exe».
      ReadRegStr $0 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
      StrCpy $1 $0 "" -15
      ${If} $1 == '\Uninstall.exe"'
        StrCpy $ultimaLegacy "1"
      ${EndIf}
      ReadRegStr $0 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
      StrCpy $1 $0 "" -15
      ${If} $1 == '\Uninstall.exe"'
        StrCpy $ultimaLegacy "1"
      ${EndIf}
      ${If} $ultimaLegacy == "1"
        ReadRegStr $ultimaLegacyDir HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
        ${If} $ultimaLegacyDir == ""
          ReadRegStr $ultimaLegacyDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
        ${EndIf}
        ${If} $ultimaLegacyDir == ""
          StrCpy $ultimaLegacyDir $INSTDIR
        ${EndIf}
        DetailPrint `ULTIMA 1.x found in $ultimaLegacyDir: its uninstaller is skipped`
        ; Ключ в HKLM перепишет эта установка; записи 1.x в HKCU — мусор, их удалил бы и сам
        ; деинсталлятор 1.x.
        DeleteRegValue HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
        DeleteRegValue HKLM "${UNINSTALL_REGISTRY_KEY}" QuietUninstallString
        DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
        DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
        ClearErrors
      ${EndIf}
      Pop $1
      Pop $0
    FunctionEnd

    ; Папка 1.x: после проверки «ULTIMA открыта» и до распаковки новой версии.
    Function ultimaLegacyCleanup
      ${If} $ultimaLegacy == "1"
      ${AndIf} $ultimaLegacyDir != ""
      ${AndIf} ${FileExists} "$ultimaLegacyDir\${APP_EXECUTABLE_FILENAME}"
        Push $0
        StrLen $0 $ultimaLegacyDir
        ${If} $0 > 3
          DetailPrint `Removing ULTIMA 1.x files from $ultimaLegacyDir`
          SetOutPath $TEMP
          RMDir /r "$ultimaLegacyDir"
          ClearErrors
        ${EndIf}
        Pop $0
      ${EndIf}
    FunctionEnd

    ; Невидимая страница после выбора папки: там установка уже решена (обычный интерфейс).
    Function ultimaLegacyGuardPage
      Call ultimaLegacyGuard
      Abort
    FunctionEnd
  !endif
!macroend

; Без интерфейса страниц нет: проверка 1.x — сразу при запуске.
!macro customInit
  ${If} ${Silent}
    Call ultimaLegacyGuard
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom ultimaLegacyGuardPage
!macroend

; Вместо штатной проверки результата деинсталлятора прошлой версии: то же самое, плюс папка 1.x.
!macro customUnInstallCheck
  ${If} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${ElseIf} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${EndIf}
  Call ultimaLegacyCleanup
!macroend

!macro customInstall
  ${IfNot} ${isUpdated}
    ${StdUtils.TestParameter} $R9 "no-start-menu-shortcut"
    ${If} $R9 == "true"
      WinShell::UninstShortcut "$newStartMenuLink"
      Delete "$newStartMenuLink"
      StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInit
  ${IfNot} ${Silent}
    Push $0
    Push $1
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "--classic" $1
    ${If} ${Errors}
    ${AndIf} ${FileExists} "$INSTDIR\resources\uninstall\ULTIMA-Uninstall.exe"
      ClearErrors
      Exec '"$INSTDIR\resources\uninstall\ULTIMA-Uninstall.exe" --uninstall "--dir=$INSTDIR"'
      ${IfNot} ${Errors}
        SetErrorLevel 0
        Quit
      ${EndIf}
    ${EndIf}
    ClearErrors
    Pop $1
    Pop $0
  ${EndIf}
!macroend
