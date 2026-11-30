; NAHC custom NSIS include — fixed upgrade path for damaged old uninstallers.
;
; BACKGROUND (2026-11-16, v2.2.30): a user upgrading from v2.2.29 hit two
; installer failures:
;   (1) uninstalling 2.2.29 failed with "NSIS Error - Installer integrity
;       check has failed" (his on-disk uninstaller was damaged);
;   (2) installing 2.2.30 then showed "Naseem Ashraf Clinic cannot be
;       closed" even though NO clinic process was running (Task Manager
;       empty, persists after restart, Retry loops forever).
; Root cause (proven by diagnostics, see
; ~/workspace/clinic-software/v2230/wine-nsis-retest.log): electron-builder
; 26.18.0's uninstallOldVersion runs the OLD uninstaller silently up to
; 5 times; when it fails every time, the installer shows the "cannot be
; closed" dialog — which here means "the old version could not be
; removed", NOT "the app is running". The shipped installers and
; uninstallers are structurally valid (7-Zip CRC tests pass); the problem
; is the upgrade path's dependence on the old uninstaller succeeding.
;
; FIX, layer 1 (customInit): runs in .onInit, before the stock
; old-version step. If an old version is registered, remove its install
; dir + registry keys ourselves — exactly what a successful old
; uninstaller would do (the new installer recreates the shortcuts and
; registry keys itself). The stock uninstallOldVersion then finds no
; UninstallString and returns at once, so a damaged old uninstaller can
; never block the upgrade. If the old app is currently running (its exe
; is locked), skip the pre-clean entirely and leave everything to the
; stock flow, which asks the user to close the app — deleting files
; under a running app and then having the user cancel would break it.
; FIX, layer 2 (customUnInstallCheck): if the old uninstaller runs
; anyway and fails, do not abort the install — log it and proceed.
;
; USER DATA IS NEVER TOUCHED: clinic data lives in %APPDATA% (Electron
; userData), never under the install dir. This script only removes the
; install dir ($LOCALAPPDATA\Programs\...) and the two registry keys,
; and only after proving the dir is really our install (it must contain
; our app exe or our uninstaller).
;
; DO NOT DELETE THIS FILE: if it is missing, electron-builder silently
; builds an installer WITHOUT this fix (no error, no warning). After
; every Windows build, check dist/builder-debug.yml — the generated
; nsis.script must contain an !include line for installer.nsh.
;
; NOTE: only core NSIS instructions are used here (no LogicLib, no new
; Vars) so this file compiles in both the installer and the uninstaller
; builds. The macros are defined in the shared header (before
; installer.nsi), so !ifmacrodef customUnInstallCheck in installUtil.nsh
; sees them.

!macro customInit
  DetailPrint "NAHC: checking for a previous install to replace"
  ; Is an old version registered? If not, this is a fresh install.
  ReadRegStr $R0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
  StrCmp $R0 "" nahcPrecleanDone

  ; Old version registered. Find its install dir (registry first;
  ; $INSTDIR — already resolved from the registry by initMultiUser —
  ; as a fallback).
  ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  StrCmp $R1 "" 0 nahcPrecleanHaveDir
  StrCpy $R1 $INSTDIR
nahcPrecleanHaveDir:
  ; If the old app exe exists, make sure the app is not running: opening
  ; it for append fails while it is locked by a running process. If it is
  ; locked, leave everything alone — the stock flow will ask the user to
  ; close the app. (The probe writes nothing: the file is closed at once.)
  IfFileExists "$R1\${APP_EXECUTABLE_FILENAME}" 0 nahcPrecleanCheckUninst
  ClearErrors
  FileOpen $R2 "$R1\${APP_EXECUTABLE_FILENAME}" a
  IfErrors nahcPrecleanRunning
  FileClose $R2
  Goto nahcPrecleanRmDir

nahcPrecleanCheckUninst:
  ; No app exe — fall back to the uninstaller file as the "this is really
  ; our install dir" proof. If neither file is there, the dir is already
  ; gone; only the stale registry keys remain.
  IfFileExists "$R1\${UNINSTALL_FILENAME}" nahcPrecleanRmDir nahcPrecleanRegOnly

nahcPrecleanRmDir:
  DetailPrint "NAHC: removing previous install dir: $R1"
  RMDir /r "$R1"
  ClearErrors

nahcPrecleanRegOnly:
  ; Remove the old install's registry keys so the stock
  ; uninstallOldVersion step finds nothing and returns at once.
  DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"
  !ifdef UNINSTALL_REGISTRY_KEY_2
    DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}"
  !endif
  DeleteRegKey SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}"
  ClearErrors

nahcPrecleanDone:
  DetailPrint "NAHC: previous-install check done"
  Goto nahcPrecleanEnd

nahcPrecleanRunning:
  DetailPrint "NAHC: previous version is running - leaving it for the standard upgrade flow"
  ClearErrors

nahcPrecleanEnd:
!macroend

; Second layer: if the old uninstaller runs anyway and fails, do not abort
; the install — log it and proceed. (Normally unreachable: customInit
; removes the old install first, so uninstallOldVersion never runs. This
; only matters if the old app was running at launch, or the registry was
; in an unexpected state.)
!macro customUnInstallCheck
  DetailPrint "NAHC: old-version removal finished (code $R0); continuing install"
  ClearErrors
!macroend

!macro customUnInstallCheckCurrentUser
  DetailPrint "NAHC: old-version removal finished (code $R0); continuing install"
  ClearErrors
!macroend
