#ifndef MyAppVersion
  #define MyAppVersion "0.2.1"
#endif
#ifndef StageDir
  #define StageDir "..\dist-win\stage"
#endif
#ifndef OutputDir
  #define OutputDir "..\dist-win"
#endif
#ifndef ChineseLangFile
  #define ChineseLangFile "Languages\ChineseSimplified.isl"
#endif

[Setup]
AppId={{8E6F4E7B-5C3F-4D3A-9C74-9D08706D776B}
AppName=PM Work
AppVersion={#MyAppVersion}
DefaultDirName={autopf}\PM Work
DefaultGroupName=PM Work
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=yes
SetupIconFile=app.ico
UninstallDisplayIcon={app}\PM Work.exe
OutputDir={#OutputDir}
OutputBaseFilename=PM-Work-{#MyAppVersion}-win-x64-setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "chinesesimplified"; MessagesFile: "{#ChineseLangFile}"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; Flags: unchecked

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\PM Work"; Filename: "{app}\PM Work.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\PM Work"; Filename: "{app}\PM Work.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\PM Work.exe"; Description: "{cm:LaunchProgram,PM Work}"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\PM Work.exe"; WorkingDir: "{app}"; Flags: nowait skipifnotsilent; Check: CmdLineParamExists('/RELAUNCH')

[Code]
function CmdLineParamExists(Param: String): Boolean;
var
  Index: Integer;
begin
  Result := False;
  for Index := 1 to ParamCount do
  begin
    if CompareText(ParamStr(Index), Param) = 0 then
    begin
      Result := True;
      Exit;
    end;
  end;
end;
