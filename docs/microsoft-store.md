# Publishing frostSnip to the Microsoft Store

frostSnip ships to the Store as an **MSIX** package. Microsoft signs and hosts MSIX
packages, so no code-signing certificate is needed.

## 1. Reserve the app in Partner Center

1. Sign in to [Partner Center](https://partner.microsoft.com/dashboard/apps-and-games/overview)
   and enroll as an individual developer if you have not already.
2. **Apps and games → New product → MSIX or PWA app**.
3. Reserve the name **frostSnip**. If it is taken, reserve a close variant and use
   that name in the listing.
4. Open **Product management → Product identity** and copy these three values:
   - `Package/Identity/Name`
   - `Package/Identity/Publisher`
   - `Package/Properties/PublisherDisplayName`

## 2. Build the Store package

Run from the repo root with the values from step 1:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-msix.ps1 `
  -IdentityName "<Package/Identity/Name>" `
  -Publisher "<Package/Identity/Publisher>" `
  -PublisherDisplayName "<Package/Properties/PublisherDisplayName>"
```

Output: `apps/desktop/src-tauri/target/msix/frostSnip_<version>_x64.msix`

The package version comes from `apps/desktop/src-tauri/tauri.conf.json`
(`2.0.0` becomes `2.0.0.0`). Every new submission needs a higher version.

## 3. Test on this PC (optional)

Turn on **Settings → System → For developers → Developer Mode**, then:

```powershell
Add-AppxPackage -Register apps/desktop/src-tauri/target/msix/stage/AppxManifest.xml
```

Remove the test install with `Get-AppxPackage *frostSnip* | Remove-AppxPackage`.

## 4. Fill in the submission

| Section | Value |
|---------|-------|
| Packages | Upload the `.msix` from step 2 |
| Pricing | Free, all markets |
| Category | Productivity (subcategory: Utilities & tools) |
| Privacy policy URL | https://github.com/Pranav-Darwai/frostsnip/blob/main/PRIVACY.md |
| Website | https://github.com/Pranav-Darwai/frostsnip |
| Support contact | https://github.com/Pranav-Darwai/frostsnip/issues |
| Age rating | Complete the questionnaire. No user content sharing, no purchases, no ads. |

**Restricted capability (`runFullTrust`) justification:**

> frostSnip is a desktop screenshot tool. It needs full trust to capture the
> screen, register a global capture shortcut, show a tray icon, and save files
> the user chooses. All processing, including OCR, runs locally.

### Store listing

**Short description**

> Capture your screen, find emails and other sensitive data, and pixelate it before you share.

**Description**

> frostSnip is a privacy-first snipping tool for Windows.
>
> Take a rectangle or full-screen snip with Ctrl+Shift+F, then mark it up in a
> clean editor. Locate PII reads the text in your screenshot on your own PC and
> highlights emails, phone numbers, card numbers, and similar details so you can
> pixelate them with one click.
>
> Nothing is uploaded. Screenshots, text recognition, and settings stay on your computer.

**Features**

- Rectangle and full-screen capture with a global shortcut
- Pixelate, arrow, pen, rectangle, line, and text tools
- Zoom to magnify a selected area in place, with selectable zoom size
- Locate PII finds sensitive text using on-device OCR
- Copy to clipboard or save as PNG

**Screenshots:** at least one, 1366×768 or larger. Capture the editor with a
pixelated email and the Zoom tool in use.

## Notes

- WebView2 is built into Windows 11 and most Windows 10 PCs. The MSIX does not
  bundle the WebView2 installer.
- The GitHub `.exe`/`.msi` installers keep working alongside the Store version.
