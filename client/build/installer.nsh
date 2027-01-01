; Removes the old Tauri build of Riftnet, which installed under a different
; folder and uninstall key, so users don't end up with two apps.
!include "FileFunc.nsh"

!define RIFTNET_TAURI_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Riftnet"

!macro customInstall
!if "${PRODUCT_NAME}" != "Riftnet Dev"
  ReadRegStr $R0 HKCU "${RIFTNET_TAURI_KEY}" "UninstallString"
  StrCmp $R0 "" riftnet_tauri_done
  StrCpy $R1 $R0 1
  StrCmp $R1 '"' 0 +3
    StrCpy $R0 $R0 "" 1
    StrCpy $R0 $R0 -1
  ${GetParent} $R0 $R1
  StrCmp $R1 $INSTDIR riftnet_tauri_done
  IfFileExists $R0 0 riftnet_tauri_key
    DetailPrint "Removing the previous Riftnet (Tauri) install from $R1"
    ExecWait '"$R0" /S _?=$R1'
    Delete $R0
    RMDir $R1
  riftnet_tauri_key:
  DeleteRegKey HKCU "${RIFTNET_TAURI_KEY}"
  riftnet_tauri_done:
!endif
!macroend
