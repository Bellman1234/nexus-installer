# NEXUS Installer

A Windows utility where people install applications from a trusted list, and remove programs they no longer want.

## Language

**Application**:
A piece of third-party software that NEXUS can install. NEXUS itself is never called an application.
_Avoid_: package, tool

**Program**:
Software that is already on this PC, whether or not it is in the Catalog. Programs are what NEXUS uninstalls.

**Protected**:
A Program the PC may need to work, such as a driver or anything from Microsoft that is not a Preinstalled app. NEXUS neither shows nor removes it.
_Avoid_: locked, system app

**Preinstalled app**:
A Program from a short, fixed list of apps that came with Windows and can be installed again from the Microsoft Store. The only Microsoft software NEXUS removes.
_Avoid_: bloatware, junk

**Startup app**:
A Program that Windows starts when someone signs in. Turning it off only stops that, and it can always be turned on again.
_Avoid_: autostart, startup item

**Problem report**:
Text that a person chooses to copy into an issue on GitHub: the versions of NEXUS, Windows and winget, and the log of the latest Queue, with the person's name taken out. NEXUS never sends it by itself.
_Avoid_: crash report, telemetry

**Broken program**:
A Program that Windows still lists although its own uninstaller is gone. NEXUS can only take it off Windows' list, after saving a copy that puts it back.
_Avoid_: ghost, orphan

**Leftover**:
A folder or shortcut that a Program left behind after it was uninstalled. It goes to the Recycle Bin only when a person ticks it.

**Catalog**:
The fixed, trusted list of every Application NEXUS offers. Nothing outside it can be installed.
_Avoid_: store, library

**Verified source**:
Where an Application's installer may come from: its publisher's own servers or releases, or the Microsoft Store. A server that the publisher merely sends people on to does not count. The file must also match the checksum recorded for it, or carry the publisher's digital signature.
_Avoid_: mirror, trusted site

**Category**:
One of the groups the Catalog is divided into.

**Device**:
Hardware on this PC, such as a graphics card or a headset, that an Application in the Catalog belongs to. NEXUS names a Device only when it is sure of it.
_Avoid_: gear, peripheral

**Checkup**:
A look at what can slow games down on this PC. It never changes anything.
_Avoid_: scan, optimization, boost

**Selection**:
The Applications or Programs a person has ticked but not yet confirmed. It starts empty.
_Avoid_: cart, basket

**Software list**:
A file that says which Applications are Installed on a PC, and names its other Programs. Opening it selects the Applications that are missing.
_Avoid_: backup, profile, export

**Edition**:
A variant of an Application released separately, such as Brave Nightly or a non-LTS Node.js.

**Installed**:
The Application is on this PC, or an Edition is that installing the Application would replace. An Edition that can sit beside the Application does not count.

**Queue**:
The confirmed Selection being worked through, one at a time. A Queue either installs or uninstalls, never both.
_Avoid_: batch, job

**Skipped**:
A Queue result meaning nothing was changed, because the Application was already up to date or updates itself, or the person skipped it or stopped the Queue first.

**Updates itself**:
An Installed Application that NEXUS cannot update, because the Application, its own installer or the Microsoft Store does that. Selecting any other Installed Application means updating it.

**Release**:
A published version of NEXUS itself. An update always means a newer Release when it is about NEXUS, and a newer version of an Application otherwise.
