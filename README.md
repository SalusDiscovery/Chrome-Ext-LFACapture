# Chrome-Ext-LFACapture

**OS- and CPU-architecture-agnostic Chrome Side Panel extension** (and optional PIN-gated standalone web app) for real-time **Lateral Flow Assay (LFA)** quantification directly alongside **Google Sheets**, **Microsoft Excel for the Web (`.xlsx`)**, or **Desktop Excel**.

Powered by the zero-dependency C++17 → WebAssembly engine from `C-Library-FastImageAnalysis` (`~273 KB` WASM, 2-step $O(N)$ Pentadiagonal ALS, flip-invariant Gaussian Test-line prior, Warrick `window.auc` shoulders, and rolling Rosner ESD outlier rejection).

---

## Quick Start (Chrome Side Panel — 30 Seconds)

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this `Chrome-Ext-LFACapture` folder.
4. Open any **Google Sheet** or **Microsoft Excel for the Web (`.xlsx`)** spreadsheet tab.
5. Click the **FIA LFA Capture** icon in Chrome's toolbar to dock the live reader in Chrome's right-hand Side Panel.

### Bench Workflow
1. Click **Start** to connect your USB microscope (e.g., ANMO Dino-Lite) or webcam — or click **Photo** to test with any saved strip image.
2. Click **Copy Header** once and paste (`Cmd+V` / `Ctrl+V`) into Row 1 of your spreadsheet next to your condition columns.
3. Place your cursor in Row 2 beside your first experimental condition.
4. Slide the strip into the green viewfinder guide until the badge shows **`LOCKED (N=9/9)`**.
5. Press **`Shift+Space`** (configurable in **Settings** to **`Shift+Enter`**, `Alt+Space`, `F8`, `F9`, or any custom shortcut) → hear the confirmation chime & see the corner toast → press **`Cmd+V`**, **`Down Arrow`**.
6. On your first capture, if your configured pixel span (`Test side` / `Opposite side`) clips the Test/Control shoulders or leaves >30% empty padding, a non-blocking banner suggests optimal integer bounds with one-click **Apply Suggested & Re-Copy Row** or **Ignore**.

---

## Single-Row Spreadsheet Output (Zero Interpolation)

Every captured row pastes cleanly into a single row with **exact raw profile values** indexed by integer pixel offset relative to the Control peak (`px_0`), flip-normalized so the **Test-line side is always negative offsets**:

- **Metadata & Quality (9 cols):** `CaptureID`, `Timestamp`, `Status`, `Rolling_N`, `Culled`, `Scale_px_mm`, `BG_Noise_MAD`, `Focus_Var`, `Glare_Frac`
- **Control Line `C` (6 cols):** `C_Peak`, `C_AUC_px`, `C_Peak_px` (`0.0`), `C_Left_px`, `C_Right_px`, `C_Peak_mm`
- **Test Line `T_A` (12 cols, repeats per line):** `T_A_Peak`, `T_A_TC_Peak_Ratio`, `T_A_AUC_px`, `T_A_TC_AUC_Ratio`, `T_A_Peak_px`, `T_A_Expected_px`, `T_A_Left_px`, `T_A_Right_px`, `T_A_Peak_mm`, `T_A_Expected_mm`, `T_A_SNR`, `T_A_Conf`
- **Vector Span Metadata (3 cols):** `Vec_Source` (`smooth` | `sig_rel` | `raw`), `Px_Test_Side`, `Px_Other_Side`
- **Raw Pixel Profile Vector (`M + N + 1` cols):** `px_-160`, ..., `px_-1`, `px_0` (Control peak), `px_+1`, ..., `px_+50`

Every peak & Warrick shoulder pixel marker aligns **1:1** with the raw pixel columns—no interpolation or resampling.

---

## Syncing Upstream `C-Library-FastImageAnalysis` Dependencies

Prebuilt WASM + JS SDK artifacts are vendored in `app/vendor/fia/` so this repo works standalone on any machine without Emscripten. Whenever you rebuild `C-Library-FastImageAnalysis` (`make wasm`), refresh dependencies with:

```bash
./scripts/sync_fia_deps.sh
```

---

## Optional Standalone Public Web Hosting + Simple PIN Gate

The exact same `app/` directory runs as a standalone web app (e.g., GitHub Pages or static HTTPS server):

1. Generate a SHA-256 hash of your chosen PIN:
   ```bash
   node -e "console.log(require('crypto').createHash('sha256').update('2468').digest('hex'))"
   ```
2. Edit `app/js/pin-config.js`, set `enabled: true`, and paste the hex hash into `pinSha256`.
3. The PIN overlay automatically activates on public `https://` hosting and is automatically bypassed inside the local Chrome Side Panel extension.

---

## Running Automated Tests

```bash
node tests/test_row_formatter.mjs
node tests/test_extension_integrity.mjs
```
