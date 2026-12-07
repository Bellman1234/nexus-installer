# NEXUS Installer

Your Windows setup, simplified. Tick the software you want, confirm, and NEXUS installs it one application at a time through Windows Package Manager (winget). It can also uninstall programs you no longer want and clean up what they leave behind.

## Download

Get `NEXUS-Installer.exe` from the [latest release](https://github.com/Bellman1234/nexus-installer/releases/latest) and open it. There is nothing to install, and NEXUS tells you when there is a newer version.

Works on 64-bit Windows 10 and 11. The file is not code-signed, so Windows SmartScreen may warn you the first time. Choose **More info**, then **Run anyway**.

## Development

Building NEXUS needs Node.js 22.18 or newer.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Installs the development dependencies. Run this first. |
| `npm run dev` | Opens NEXUS with hot reload. |
| `npm test` | Checks the catalog, detection, queue, uninstalling, updates and settings. Changes nothing on the PC. |
| `npm run build` | Type-checks and builds the app into `dist` and `dist-electron`. |
| `npm run dist` | Tests, builds, and creates `release/NEXUS-Installer.exe`. |
| `npm run release` | Does the same, then signs the file and publishes it on GitHub. |

Keep the project in a folder with a short path, such as `C:\Projects\nexus`. In a deeply nested folder, `npm run dist` fails with `!include: could not open file`, because the tool that makes the `.exe` cannot read paths over 260 characters.

## Publishing a new version

1. Change `version` in `package.json`.
2. Add a `## <version>` section to `CHANGELOG.md`. Its list is what people see in the update window.
3. Commit and push, then run `npm run release`. It needs the GitHub CLI, signed in with `gh auth login`.

NEXUS accepts only updates signed with the private key in `%USERPROFILE%\.nexus\update-key.pem`. Never put that file on GitHub, and keep a backup. Without it, no installed copy of NEXUS can be updated again, and everyone has to download the next version by hand.

## Adding an application

1. Check the ID: `winget show --id <ID> --exact --source winget`
2. Add an entry to `src/data/applications.ts`.
3. Set `displayName` to what Windows Settings calls it under Installed apps. winget's own list leaves some applications out.
4. Put a logo in `src/assets/logos`, named after the entry's `id`.
5. Change the expected count in `tests/services.test.ts`, then run `npm test`.

Read the installer type in step 1. If it says `portable` but the file is really a setup program, as with Roblox, winget will not install it properly and the entry needs `direct`.

## How it is organized

- `src` is the interface. It has no access to Node.js, files or commands.
- `electron/preload.ts` is the short list of actions the interface may ask for.
- `electron/main.ts` checks each request and owns the window and settings.
- `electron/services` detects, downloads and installs. It installs only what is in the catalog and never uses a shell to start winget. `programs.ts` decides which programs are protected, `leftovers.ts` finds what they leave behind, and `updater.ts` updates NEXUS itself.
- `GLOSSARY.md` defines the words used in the code and the interface.

## Good to know

- NEXUS runs as a normal user. Windows asks for permission when an installer needs it.
- `NEXUS-Installer.exe` needs no setup. Each start unpacks it to a temporary folder, which is deleted when NEXUS closes.
- Keep `unpackDirName` set to `true` in `package.json`. It gives every start its own folder. Otherwise, opening NEXUS twice deletes files the first copy is using.
- Leftovers are folders and shortcuts with exactly the program's name, in the usual places. The registry is not searched. Nothing is ticked beforehand, and what is ticked goes to the Recycle Bin.
- Settings and logs are in `%APPDATA%\NEXUS Installer`. To remove NEXUS, turn off Start with Windows, then delete the `.exe` and that folder.
