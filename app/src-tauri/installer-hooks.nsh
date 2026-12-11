; Mitch Monitor installer hooks (Tauri NSIS).
; Installs the PawnIO driver and registers the sensor service so the app never needs admin rights itself.

!macro NSIS_HOOK_PREINSTALL
  DetailPrint "Stopping Mitch Monitor sensor service (if running)..."
  nsExec::ExecToLog 'sc.exe stop MitchMonitorSensors'
  Sleep 1500
!macroend

!macro NSIS_HOOK_POSTINSTALL
  DetailPrint "Installing the PawnIO driver (hardware access)..."
  nsExec::ExecToLog '"$INSTDIR\service\PawnIO_setup.exe" -install -silent'

  DetailPrint "Registering the Mitch Monitor sensor service..."
  nsExec::ExecToLog 'sc.exe delete MitchMonitorSensors'
  Sleep 500
  ; Starts on demand: the app starts it on launch and it stops itself when the app is closed.
  nsExec::ExecToLog 'sc.exe create MitchMonitorSensors binPath= "\"$INSTDIR\service\MitchMonitor.SensorService.exe\"" start= demand DisplayName= "Mitch Monitor Sensors"'
  nsExec::ExecToLog 'sc.exe description MitchMonitorSensors "Reads hardware sensors for Mitch Monitor while the app is open (LibreHardwareMonitor + PresentMon)."'
  nsExec::ExecToLog 'sc.exe failure MitchMonitorSensors reset= 86400 actions= restart/5000/restart/5000'
  ; Default service permissions, plus "start" (RP) for interactive users so the app needs no admin rights.
  nsExec::ExecToLog 'sc.exe sdset MitchMonitorSensors "D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWRPLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)"'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DetailPrint "Removing the Mitch Monitor sensor service..."
  nsExec::ExecToLog 'sc.exe stop MitchMonitorSensors'
  Sleep 1500
  nsExec::ExecToLog 'sc.exe delete MitchMonitorSensors'
!macroend
