!macro customInit
  ; Yeni Setup ilk açıldığında, eski sürüm henüz kaldırılmadan çalışır
  IfFileExists "$INSTDIR\PlakaTespit\config.yaml" 0 +2
    CopyFiles /SILENT "$INSTDIR\PlakaTespit\config.yaml" "$APPDATA\HYBS_Kantar_pts_config_backup.yaml"
!macroend

!macro customInstall
  ; Yeni sürüm dosyaları kopyalandıktan sonra çalışır
  IfFileExists "$APPDATA\HYBS_Kantar_pts_config_backup.yaml" 0 +3
    CopyFiles /SILENT "$APPDATA\HYBS_Kantar_pts_config_backup.yaml" "$INSTDIR\PlakaTespit\config.yaml"
    Delete "$APPDATA\HYBS_Kantar_pts_config_backup.yaml"
!macroend
