; Instalador do Rpg Telepatia (Inno Setup): por usuário, sem pedir administrador.
; Montado por build.ps1. O programa atualiza sozinho rodando este instalador em modo silencioso.
#ifndef Version
  #define Version "0.0.0"
#endif

[Setup]
AppId=RpgTelepatia
AppName=Rpg Telepatia
AppVersion={#Version}
AppVerName=Rpg Telepatia {#Version}
AppPublisher=GuigaToledo
AppPublisherURL=https://github.com/GuigaToledo/rpg-telepatia
AppSupportURL=https://github.com/GuigaToledo/rpg-telepatia/issues
VersionInfoVersion={#Version}
VersionInfoDescription=Instalador do Rpg Telepatia
DefaultDirName={localappdata}\Programs\Rpg Telepatia
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
MinVersion=10.0
OutputDir=dist
OutputBaseFilename=RpgTelepatia-Setup
SetupIconFile=build\Rpg Telepatia\resources\app\icon.ico
UninstallDisplayIcon={app}\resources\app\icon.ico
UninstallDisplayName=Rpg Telepatia
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[InstallDelete]
; sobra do instalador antigo
Type: files; Name: "{app}\Desinstalar.exe"

[Registry]
; entrada de desinstalação do instalador antigo
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Uninstall\RpgTelepatia"; ValueType: none; Flags: deletekey

[Files]
Source: "build\Rpg Telepatia\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autodesktop}\Rpg Telepatia"; Filename: "{app}\Rpg Telepatia.exe"; IconFilename: "{app}\resources\app\icon.ico"
Name: "{autoprograms}\Rpg Telepatia"; Filename: "{app}\Rpg Telepatia.exe"; IconFilename: "{app}\resources\app\icon.ico"

[Run]
Filename: "{app}\Rpg Telepatia.exe"; Description: "Abrir o Rpg Telepatia"; Flags: nowait postinstall skipifsilent
; atualização automática: reabre o programa depois de instalar
Filename: "{app}\Rpg Telepatia.exe"; Flags: nowait; Check: Relaunch

[Code]
function Relaunch: Boolean;
begin
  Result := WizardSilent and (Pos('/RELAUNCH', UpperCase(GetCmdTail)) > 0);
end;
