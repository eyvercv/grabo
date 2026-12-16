<p align="center">
  <img src="./.github/banner-en.png" alt="Grabo" width="100%">
</p>

<p align="center">
  <b>What you see, on your disk.</b><br>
  <i>Save the video, photo or GIF you have open on any website, with one button.</i><br>
  <sub>Version 2.3.0 · <a href="https://github.com/eyvercv/grabo/releases/latest/download/grabo.zip">Download</a> · <a href="https://eyver.my/grabo/">Website</a> · <a href="https://github.com/eyvercv/grabo">Star the project</a></sub>
</p>

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#brand">Brand</a> ·
  <a href="#tech-stack">Tech stack</a> ·
  <a href="#install">Install</a>
</p>

<p align="center"><sub>English · <a href="README-ES.md">Español</a> · <a href="README-ZH.md">中文</a></sub></p>

<p align="center">
  <img src="./docs/imagenes/portada-en.png" alt="Grabo side panel recording a YouTube video in top quality" width="900">
</p>

## What it does

Grabo is a Chrome extension with a **side panel**. Open it with the icon or `Alt+Shift+A` and it lists the images, GIFs and videos of the tab you are on, **starting with what is open and visible right now**. It downloads them with one click. It runs in your browser, with no server of its own, no account and no analytics. The interface is in Spanish.

<p align="center">
  <img src="./docs/imagenes/pantallas-en.png" alt="Three real cases: a Wikipedia photo viewer, a YouTube video and animated GIFs on Wikimedia Commons" width="900">
</p>

### Use

- **On screen (default)**: **Lo que estás viendo** («what you are viewing») shows what covers the centre of the page: an Instagram reel or carousel preview, Wikipedia's photo viewer, the YouTube player. It arrives already ticked. **También en pantalla** («also on screen») lists the rest of what is visible.
- **Filters**: En pantalla · Todo (all) · Imágenes · GIF · Vídeo. Hidden media only shows up under *Todo*.
- **Images, GIFs and direct videos** download to `Downloads/Grabo/<site>/`. Several files at once arrive in a single ZIP. Images use the largest candidate of the `srcset`. GIFs include the mp4 files X uses for its GIFs.
- **Videos** from any site, social or not, go to the bundled engine (yt-dlp + ffmpeg), which the browser starts and stops by itself: direct files, HLS and DASH streams, players embedded from another site and pages of YouTube, Instagram, TikTok, X, Facebook, Vimeo, Twitch, Reddit, Pinterest, Threads, Dailymotion and the rest yt-dlp knows. Each video downloads in up to 16 parallel parts, three videos at a time, and is joined at the end. **Instagram** uses the session already open in the tab.
- **Quality** (*Calidad*): the best available by default, or a limit from 4K to 360p. It is remembered.
- **Selection**: tick the tiles you want and press **Descargar (N)**; **↓** on a tile downloads only that one. **Elegir** ticks in one click what is open, everything, only videos, only images or nothing.
- **Refresh**: the panel reads again by itself when you change tab, when the URL changes and when the pointer returns to the panel. **↻** forces it.
- **Shortcut**: `Alt+Shift+A` (change it in `chrome://extensions/shortcuts`).

### How it works

- **Reading**: on each read, `panel.js` injects `medios.js` and `recolector.js` into the active tab. The collector gathers `<img>` (with `srcset` and `<picture>`), `<video>` and its poster, embedded players, CSS backgrounds, links to media files and `og:image`/`og:video` tags. It drops icons and avatars smaller than 64 px and repeated URLs.
- **What is open**: a visible dialog that covers the centre of the screen (Instagram preview, lightbox) or, failing that, the block with media at the centre. Inside it, only what is within its frame counts as visible, so the other photos of a carousel stay out. A cookie banner does not count as open.
- **Order**: open first, then visible, then closest to the centre and largest. Up to 800 items per page.
- **File names**: taken from the URL, cleaned of special and control characters. Only a media extension is kept (`jpg`, `png`, `gif`, `webp`, `avif`, `bmp`, `mp4`, `webm`, `mov`, `m4v`, `ogv`); anything else, such as `.exe`, gets the extension of its type.
- **Streaming**: `background.js` notes in memory the HLS/DASH lists each tab requests, and the engine downloads them when yt-dlp does not know the site. The engine talks over Native Messaging: no open port, and only this extension can use it.
- **Security**: the collector discards URLs that point to the internal network (`localhost`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*` and hosts without a dot) unless they are the same host as the page, and URLs that are too large (over 8,192 characters, 2 MB for `data:` images). A web page cannot make Grabo request your router or a cloud metadata service. Only `http`, `https` and `data:image` URLs are accepted.
- **Permissions**:
  - `sidePanel`: the panel.
  - `scripting`: inject the collector into the active tab.
  - `downloads`: save files to `Downloads/Grabo/`.
  - `nativeMessaging`: talk to the engine on your machine.
  - `webRequest`: see which video lists the page requests. It observes only; it changes and blocks nothing.
  - `storage`: keep those lists in memory until the page changes or the browser closes.
  - `<all_urls>` (host access): needed to read the active tab again when it changes, without you clicking anything. The trade-off is that Grabo can read any page you visit while it is installed; it only lists media and video streams, and sends nothing anywhere except the engine on your own machine and, for an Instagram video, its number to Instagram itself. With the panel open, the engine reads the page of the open video ahead of time, so it contacts that site before you click; nothing is saved until you press the button.
  - The `tabs` permission is not requested.

### Limits

- The engine needs Windows, Python, ffmpeg and one run of `motor\instalar.bat`. Without it, images, GIFs and direct mp4/webm files still download, and the panel says what is missing.
- DRM-protected videos (Netflix, Disney+…), live broadcasts and videos that require signing in to the site (other than Instagram) cannot be downloaded. Vimeo now asks for an account on many videos.
- Chrome does not allow reading some pages: settings, the Web Store, PDFs and the new tab page. The panel says so.
- Grabo lists what the page has loaded. Media that loads only on scroll or click shows up after you read again (**↻**).
- Instagram needs an open session: without it the site answers 401. The automated test uses a simulated page; the real site was checked by hand with two reels and may change without notice.
- The side panel and Edge: the end-to-end tests and screenshots ran with the extension loaded in Edge.

### Files

| File | What it does |
| --- | --- |
| `manifest.json` | Manifest V3: side panel, `Alt+Shift+A` shortcut and permissions |
| `background.js` | makes the icon open the side panel and notes the video lists of each tab |
| `motor/` | the video engine (`motor.py`), its installer and its test |
| `panel.html/css/js` | the panel: filters, tiles, selection, downloads and calls to the engine |
| `medios.js` | pure functions: platforms, best `srcset`, type, streaming, internal network, order and file names |
| `zip.js` | joins several downloads into one ZIP, with no libraries |
| `recolector.js` | injected into the page: finds the open media and collects every item |
| `fonts/` | Bricolage Grotesque 800 and Hanken Grotesk, with their licence |
| `iconos/` | `grabo.svg` and the PNG icons |
| `marca/` | logo, tokens, brand guidelines and video |
| `test/` | unit, end-to-end, real-site and screenshot scripts |
| `docs/` | the [website](https://eyver.my/grabo/), the README images (`docs/imagenes/`) and what generates them (`docs/fuente/`) |

## Local library

Hover over an image, GIF, video or audio to bookmark it in a named folder, transcribe its audio to a TXT named after the media, or download it. Video downloads offer the original or MP3 audio. In the side panel, open **Biblioteca** to create folders, search saved items and reveal their files. Right-click selected text and choose **Guardar selección en Grabo** to save it in the active folder.

Biblioteca keeps bookmarks and selected text. Transcripts are stored under `Downloads/Grabo/Biblioteca`. The file manager opens when downloads finish. After upgrading, rerun `motor/instalar.bat` for MP3 conversion and local transcription. Each model downloads on first use. Processing runs on your computer.

In **Biblioteca**, select an entire folder, move or remove several items, or delete a folder and move its contents elsewhere. Removing entries keeps downloaded files on disk.

On YouTube, the voice button offers creator captions, automatic captions and available translations. Export TXT or SRT without downloading the video. Local transcription offers a fast mode (Whisper Tiny) and a more accurate mode (Whisper Base).

## Brand

<p align="center">
  <a href="./marca/video/grabo-en.mp4"><img src="./marca/video/grabo-en.webp" alt="Watch the video" width="900"></a>
  <br><a href="./marca/video/grabo-en.mp4">▶ Watch the video</a>
</p>

*Grabo* is Spanish for «I record» and «I save». The symbol is a record button with a slot cut into it: what you see drops through it and stays on your disk. It is used as the app icon, as the selection mark in the panel and, at large size, as the only illustration.

<p align="center">
  <img src="./docs/imagenes/paleta-en.png" alt="Grabo palette: Dot, Link, Ink, Grey, Line, Paper and White" width="760">
</p>

- **Files**: [logo and symbol](./marca/logo) (SVG and PNG, light, dark and one ink), [tokens](./marca/tokens) (CSS, SCSS, DTCG, Tailwind), [brand guidelines, PDF](./marca/manual/grabo-guidelines.pdf) and [ads](./docs/imagenes/anuncios) in three sizes.
- **Colour**: one orange, the **dot** `#F94A16`, for the symbol and the main button, always with ink text on top (5:1). As text it darkens to `#D03908` (4.9:1 on white). Ink `#1B1A17`, grey `#5B5351`, line `#E8E5E5`, paper `#F5F2F2`.
- **Dark mode**: the panel follows the browser: background `#140E0C`, surfaces `#211A18` and `#312927`, text `#FCFAF9`.
- **Type**: Bricolage Grotesque 800 for the name and headings, always in lowercase in the logo; Hanken Grotesk for everything else. Both are bundled in [`fonts/`](fonts/).

## Tech stack

| Layer | Choice |
| --- | --- |
| Extension | Chrome Manifest V3, plain JavaScript, no framework or build |
| UI | Side panel, plain CSS, light and dark; Bricolage Grotesque and Hanken Grotesk |
| Downloads | `chrome.downloads` and a Python engine (yt-dlp, ffmpeg) over Native Messaging, to `Downloads/Grabo/<site>/` |
| Unit tests | `node --test test/`, no dependencies |
| End to end | Playwright with the real extension loaded in Edge |

## Install

1. Download [`grabo.zip`](https://github.com/eyvercv/grabo/releases/latest/download/grabo.zip) and unzip it in a folder you will keep (or clone this repository).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. **Load unpacked** → pick the unzipped folder.
4. For videos, open `motor\instalar.bat` once (it needs [Python](https://www.python.org/downloads/)) and reload the extension. There is nothing to keep running.
5. Click the Grabo icon or press `Alt+Shift+A` to open the panel.

Upgrading from 1.5.0 or earlier? Remove the old one and load the new folder; from 1.5.0 it keeps its ID and the engine, which only needs `motor\instalar.bat` again if you move its folder. New downloads go to `Downloads/Grabo/`; the old folder stays where it is.

Tests for the pure functions: `node --test test/`. Engine: `python motor/test_motor.py`. End to end, with the real extension in Edge and real downloads: `PLAYWRIGHT_DIR=<folder with playwright> node test/e2e.mjs`. Against ten real sites: `PLAYWRIGHT_DIR=<folder with playwright> node test/sitios.mjs`. Screenshots: `PLAYWRIGHT_DIR=<folder with playwright> node test/capturas.mjs`. The README images are regenerated with `node docs/fuente/generar.mjs`.

No keys or accounts live in this repository: the extension has no server of its own.

## Credits and license

Made by **eyvercv** ([@eyvercv](https://github.com/eyvercv)). Bricolage Grotesque and Hanken Grotesk are open fonts ([SIL OFL](fonts/OFL.txt)). Screenshots are real captures of public pages: Wikipedia (photo of a peacock by Wilfredo Rodríguez, CC0), YouTube (*Big Buck Bunny*, Blender Foundation) and Wikimedia Commons.
